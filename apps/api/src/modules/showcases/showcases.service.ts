import { Injectable } from "@nestjs/common";
import { cleanRichText } from "../../common/utils/rich-text";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { optionalUuid, pickEnum } from "../../common/utils/validate";
import { AuditService } from "../audit-logs/audit.service";
import { BLOCK_TYPES, CreateShowcaseDto, RejectShowcaseDto, ShowcaseBlock, UpdateShowcaseDto } from "./dto/showcase.dto";
import { ShowcaseBatchDto } from "./dto/showcase-batch.dto";
import { RequestPublicDto, ReviewPublicDto } from "./dto/showcase-public.dto";

/** 公开申请的四种状态（与 schema 的 ShowcasePublicRequest 一致）。 */
const PUBLIC_REQUESTS = ["none", "pending", "approved", "rejected"] as const;
/** 可见性档位（与 schema 的 ShowcaseVisibility 一致）。 */
const VISIBILITIES = ["school_only", "campus_network_readonly", "internet_public"] as const;

/** 审核列表要展示的作者字段：姓名 + 权威班级（users.class_id）。 */
const AUTHOR_SELECT = {
  id: true,
  name: true,
  classId: true,
  className: true,
} as const;

/** 白名单清洗：只保留已知类型与字段，杜绝把任意 JSON/脚本透传到页面。 */
function cleanBlocks(raw: unknown): ShowcaseBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object")
    .map((b): ShowcaseBlock | null => {
      const type = String(b.type || "paragraph");
      const safe: ShowcaseBlock = {
        type: (BLOCK_TYPES as readonly string[]).includes(type)
          ? (type as ShowcaseBlock["type"])
          : "paragraph",
      };
      if (typeof b.text === "string") safe.text = b.text.slice(0, 5000);
      if (typeof b.src === "string") {
        const src = b.src.trim().slice(0, 500);
        // 只允许站内路径与 http(s) 图片，挡掉 javascript: / data: 之类的注入
        if (/^(https?:\/\/|\/)/i.test(src)) safe.src = src;
      }
      if (typeof b.caption === "string") safe.caption = b.caption.slice(0, 500);
      if (safe.type === "image" && !safe.src) return null;
      if (safe.type !== "image" && !safe.text) return null;
      return safe;
    })
    .filter((b): b is ShowcaseBlock => b !== null)
    .slice(0, 200);
}

/**
 * 富文本正文清洗：只保留排版标签，剥离 script/style、事件属性与危险协议。
 * 图片与链接只允许 http(s) 或站内 / 路径，挡住 javascript:、data:、//外链。
 * 产出可直接 dangerouslySetInnerHTML，无需前端再做过滤。
 */
/** 富文本清洗走公共实现：成果与成长报告章节必须同一套规则。 */
function cleanHtml(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  return cleanRichText(raw) || undefined;
}


type ShowcaseRow = {
  id: string;
  title: string;
  summary: string | null;
  content: string | null;
  bodyHtml?: string | null;
  blocks: unknown;
  coverStorageKey: string | null;
  authorId?: string | null;
  status: string;
  visibility: string;
  containsMinors: boolean;
  consentStatus: string;
  createdAt: Date;
  /** V2.6.4 · 公开申请流转 */
  publicRequest?: string;
  publicRequestNote?: string | null;
  publicRequestAt?: Date | null;
  publicReviewedBy?: string | null;
  publicReviewedAt?: Date | null;
};

/** 审核视角要带的作者信息（姓名 + 权威班级）。 */
type ShowcaseRowWithAuthor = ShowcaseRow & {
  author?: { id: string; name: string; classId: string | null; className: string | null } | null;
};

/**
 * 「已公开」的判定条件。
 *
 * 两批数据两种口径：
 *  - 管理员创建的成果（author_id 为空）—— 首页成果墙那一批，发布即可见；
 *  - 学生创建的成果（author_id 非空）—— 必须先走「申请公开 → 审核通过」，
 *    也就是 public_request = approved，否则即使状态是 published 也不进任何对外列表。
 */
function publicGate(): Prisma.ShowcaseWhereInput {
  return { OR: [{ authorId: null }, { publicRequest: "approved" }] };
}

/**
 * 学生成果被管理员直接发布时，等同于管理员替这条申请做了「通过」。
 *
 * 不这么做就会留下「状态是 published 但没审核过」的空洞：
 * 公开列表要求 public_request = approved，管理员点了发布却看不见东西。
 */
function publishData(row: { authorId?: string | null }, actorId?: string): Prisma.ShowcaseUpdateInput {
  return row.authorId
    ? {
        status: "published",
        publicRequest: "approved",
        publicReviewedAt: new Date(),
        ...(actorId ? { publicReviewedBy: actorId } : {}),
      }
    : { status: "published" };
}

function toPublic(row: ShowcaseRow) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    content: row.content,
    // 写库时已经清洗过一次；这里再洗一遍是纵深防御：历史数据、
    // 绕过 API 直接写库的迁移脚本都可能留下未清洗的 HTML，
    // 而前端详情页是把这个字段直接 dangerouslySetInnerHTML 的。
    // cleanRichText 幂等，重复清洗不改变已合规的内容。
    body_html: cleanHtml(row.bodyHtml ?? "") ?? "",
    blocks: cleanBlocks(row.blocks),
    cover_storage_key: row.coverStorageKey,
    author_id: row.authorId ?? null,
    status: row.status,
    visibility: row.visibility,
    contains_minors: row.containsMinors,
    consent_status: row.consentStatus,
    published_at: row.createdAt,
    created_at: row.createdAt,
  };
}

/**
 * 学生自己看的那一份：比公开视图多出「公开申请」四个字段。
 * 学生要知道自己这条被批了没有、被驳回的原因是什么。
 */
function toOwned(row: ShowcaseRow) {
  return {
    ...toPublic(row),
    public_request: row.publicRequest ?? "none",
    public_request_note: row.publicRequestNote ?? null,
    public_request_at: row.publicRequestAt ?? null,
    public_reviewed_at: row.publicReviewedAt ?? null,
  };
}

/** 审核视角的那一份：在学生视角基础上再带作者与班级。 */
function toStaff(row: ShowcaseRowWithAuthor) {
  return {
    ...toOwned(row),
    author_name: row.author?.name ?? null,
    author_class_id: row.author?.classId ?? null,
    author_class_name: row.author?.className ?? null,
  };
}

@Injectable()
export class ShowcasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 公开列表只出已发布；后台管理列表（includeUnpublished）需要看到草稿/待审/下架条目。
   *
   * 学生成果（author_id 非空）必须同时满足「已审核通过」才进公开列表，
   * 否则它只出现在学生自己的「我的成果」页。
   *
   * 后台列表额外支持按「公开申请状态 / 可见性 / 关键词 / 班级 / 作者」筛选，
   * 供管理员在成果管理页里定位待审核的学生成果。
   */
  async list(query: Record<string, string | undefined>, includeUnpublished = false) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.ShowcaseWhereInput = { deletedAt: null };
    if (!includeUnpublished) {
      where.status = "published";
      Object.assign(where, publicGate());
      // V2.9.9：公开列表只出「互联网公开」这一档。
      // 之前这里只卡 status + publicGate，没卡 visibility：
      // 匿名打开 /showcases 会看到 school_only（校内可见）/ campus_network_readonly
      // 的条目 —— 校内可见不该等于任何人（含未登录）都能看。
      // 与 detail() / detailForActor(匿名) 的 visibility === "internet_public" 口径对齐。
      where.visibility = "internet_public";
    } else {
      const publicRequest = pickEnum(query.public_request, PUBLIC_REQUESTS, "公开申请状态");
      if (publicRequest) where.publicRequest = publicRequest;
      const visibility = pickEnum(query.visibility, VISIBILITIES, "可见性");
      if (visibility) where.visibility = visibility;
      const keyword = query.keyword?.trim();
      if (keyword) {
        where.OR = [
          { title: { contains: keyword, mode: "insensitive" } },
          { summary: { contains: keyword, mode: "insensitive" } },
        ];
      }
      const classId = optionalUuid(query.class_id, "班级");
      const authorId = optionalUuid(query.author_id, "作者");
      if (classId || authorId) {
        where.author = {
          AND: [
            ...(classId ? [{ classId }] : []),
            ...(authorId ? [{ id: authorId }] : []),
          ],
        };
      }
    }
    const [items, total] = await Promise.all([
      this.prisma.showcase.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        // 只有后台列表需要作者信息与公开申请状态；
        // 公开列表保持原来的形状，不把申请说明 / 驳回原因带给无关的人。
        ...(includeUnpublished ? { include: { author: { select: AUTHOR_SELECT } } } : {}),
      }),
      this.prisma.showcase.count({ where }),
    ]);
    return pageResult(items.map(includeUnpublished ? toStaff : toPublic), total, page, limit);
  }

  /**
   * 学生「我发布的成果」：只看自己 author_id 的条目，含未生效状态，便于学生确认提交结果。
   * 默认按时间倒序，与公开列表口径一致。
   *
   * 附带「公开申请」四个字段：学生要能在自己这一页看到
   * 「有没有申请过 / 审到哪一步 / 被驳回的原因是什么」。
   */
  async listMine(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.ShowcaseWhereInput = { deletedAt: null, authorId: actor.id };
    const [items, total] = await Promise.all([
      this.prisma.showcase.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.showcase.count({ where }),
    ]);
    return pageResult(items.map(toOwned), total, page, limit);
  }

  /** 学生读取自己发布的某条成果；不是自己的直接 404，不泄露存在性。 */
  async detailOwned(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({
      where: { id, deletedAt: null, authorId: actor.id },
    });
    if (!row) throw Errors.notFound("成果不存在");
    return toOwned(row);
  }

  /**
   * 按登录角色的可见范围读取一条成果详情。
   *
   * 权限三档（越权一律 404，不泄露条目是否存在）：
   *  - admin    → 任意未删除条目（含草稿 / 待审 / 未公开），可看后台全貌；
   *  - teacher  → 只看「其负责学生」（teacher_classes 班级下的 users.class_id）的成果；
   *  - student  → 只看 author_id = 自己的成果；
   *  - 其余 / 匿名 → 只等同公开详情 detail()，未对外公开的一律 404。
   *
   * 为什么单独开一个方法而不是放宽 detail()：detail() 是匿名可读的公开口子，
   * 对外口径不能因为后台要看草稿而被放宽。这里返回 toStaff / toOwned 形状，
   * 带作者与公开申请字段，方便详情页展示归属与审核状态。
   */
  async detailForActor(actor: AuthUser | null, id: string) {
    const row = await this.prisma.showcase.findFirst({
      where: { id, deletedAt: null },
      include: { author: { select: AUTHOR_SELECT } },
    });
    if (!row) throw Errors.notFound("成果不存在");

    if (!actor) {
      // 未登录：等同公开详情（只在 internet_public 且已审核公开时给看）。
      if (row.status !== "published") throw Errors.notFound("成果不存在");
      if (row.authorId && row.publicRequest !== "approved") throw Errors.notFound("成果不存在");
      if (row.visibility !== "internet_public") throw Errors.notFound("成果不存在");
      if (row.containsMinors && row.consentStatus !== "verified") {
        throw Errors.notFound("成果不存在");
      }
      return toPublic(row);
    }

    if (actor.role === "admin") return toStaff(row);

    if (actor.role === "teacher") {
      const classIds = await this.teacherClassIds(actor.id);
      const authorClassId = row.author?.classId ?? null;
      const isOwnStudent = Boolean(row.authorId) && Boolean(authorClassId) && classIds.includes(authorClassId as string);
      if (!isOwnStudent) throw Errors.notFound("成果不存在");
      return toStaff(row);
    }

    if (actor.role === "student") {
      if (row.authorId !== actor.id) throw Errors.notFound("成果不存在");
      return toOwned(row);
    }

    throw Errors.notFound("成果不存在");
  }

  /**
   * 博客详情页：仅已发布、已审核公开且授权合规的条目可被匿名访问。
   *
   * 学生成果（author_id 非空）必须走过「申请公开 → 审核通过」才谈得上公开，
   * 所以这里除了 status/visibility，还要看 public_request = approved；
   * 管理员自己创建的成果（author_id 为空）不受这一层约束。
   */
  async detail(id: string) {
    const row = await this.prisma.showcase.findFirst({
      where: {
        id,
        deletedAt: null,
        status: "published",
        ...publicGate(),
      },
    });
    if (!row || row.visibility !== "internet_public") throw Errors.notFound("成果不存在");
    if (row.containsMinors && row.consentStatus !== "verified") {
      throw Errors.notFound("成果不存在");
    }
    return toPublic(row);
  }

  /**
   * 管理员 / 教师代学生记录成果。
   *
   * 这不是「谁录的」而是「谁做的」——成果的归属人是学生本人。
   * 三种情形：
   *   · 不传 author_id → 平台级成果，不归属任何学生，就是首页成果墙那一批；
   *   · 传了 author_id → 归属该学生，落进学生的「我的成果」，
   *     想上首页仍要走「申请公开 → 审核」；
   *   · 教师传了不属于自己班的学生的 id → 403，教师只能给本班学生记成果。
   *
   * 教师权限的收敛点在这里：teacherClassIds → users.class_id，
   * 与「老师只看本班学生」是同一套口径。
   */
  async create(actor: AuthUser, dto: CreateShowcaseDto) {
    let authorId: string | null = null;
    if (dto.author_id) {
      const target = await this.prisma.user.findFirst({
        where: { id: dto.author_id, deletedAt: null },
        select: { id: true, role: true, classId: true },
      });
      if (!target) throw Errors.notFound("指定的学生不存在");
      if (target.role !== "student") throw Errors.validation("成果只能归属给学生");
      if (actor.role === "teacher") {
        const classIds = await this.teacherClassIds(actor.id);
        if (!target.classId || !classIds.includes(target.classId)) {
          throw Errors.forbidden("只能为本班学生记录成果");
        }
      }
      authorId = target.id;
    }

    const row = await this.prisma.showcase.create({
      data: {
        title: dto.title,
        summary: dto.summary,
        content: dto.content,
        bodyHtml: cleanHtml(dto.body_html) ?? null,
        blocks: cleanBlocks(dto.blocks),
        coverStorageKey: dto.cover_storage_key,
        authorId,
        // 口径：平台级成果默认公开到互联网。含未成年人且未核验的，publish() 会拦下。
        // 归属学生的成果先落校内可见，要不要公开由学生申请、审核人定档。
        status: authorId ? "pending_review" : undefined,
        visibility: dto.visibility || (authorId ? "school_only" : "internet_public"),
        publicRequest: authorId ? "none" : undefined,
        containsMinors: dto.contains_minors ?? Boolean(authorId),
        consentStatus: dto.consent_status || "unverified",
      },
    });
    await this.audit.write(actor.id, "showcase_create", "showcases", row.id, {
      author_id: authorId,
      title: row.title,
    });
    return authorId ? toOwned(row) : toPublic(row);
  }

  /**
   * 后台编辑博客：标题、摘要、正文、图文块、封面、可见性。
   *
   * 管理员创建的成果（author_id 为空）一直是「首页成果墙」那一批数据，
   * 口径不随学生成果的审核流变化。
   */
  async update(actor: AuthUser, id: string, dto: UpdateShowcaseDto) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const data: Record<string, unknown> = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.summary !== undefined) data.summary = dto.summary;
    if (dto.content !== undefined) data.content = dto.content;
    if (dto.body_html !== undefined) data.bodyHtml = cleanHtml(dto.body_html);
    if (dto.blocks !== undefined) data.blocks = cleanBlocks(dto.blocks);
    if (dto.cover_storage_key !== undefined) data.coverStorageKey = dto.cover_storage_key;
    if (dto.visibility !== undefined) data.visibility = dto.visibility;
    if (dto.contains_minors !== undefined) data.containsMinors = dto.contains_minors;
    if (dto.consent_status !== undefined) data.consentStatus = dto.consent_status;
    const updated = await this.prisma.showcase.update({ where: { id }, data });
    await this.audit.write(actor.id, "showcase_update", "showcases", id, {
      fields: Object.keys(data),
    });
    return toPublic(updated);
  }

  async publish(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    if (row.containsMinors && row.consentStatus !== "verified" && row.visibility === "internet_public") {
      throw Errors.conflict("含未成年人且未核验不得公开到互联网");
    }
    const updated = await this.prisma.showcase.update({
      where: { id },
      // 学生成果被管理员直接发布，等同于管理员替这条申请做了「通过」；
      // 否则会出现「状态是 published 但没审核过」的空洞，公开列表的口径就自相矛盾了。
      data: publishData(row, actor.id),
    });
    await this.audit.write(actor.id, "showcase_publish", "showcases", id, {});
    return toPublic(updated);
  }

  async unpublish(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const updated = await this.prisma.showcase.update({
      where: { id },
      // 下架后学生成果回到「未申请」，可以重新发起公开申请。
      data: row.authorId
        ? { status: "pending_review", publicRequest: "none", publicRequestAt: null }
        : { status: "pending_review" },
    });
    await this.audit.write(actor.id, "showcase_unpublish", "showcases", id, {});
    return toPublic(updated);
  }

  async reject(actor: AuthUser, id: string, dto: RejectShowcaseDto) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const updated = await this.prisma.showcase.update({
      where: { id },
      // 管理员直接驳回成果时，学生成果的公开申请一并退回「未申请」。
      data: row.authorId
        ? { status: "rejected", publicRequest: "none", publicRequestAt: null }
        : { status: "rejected" },
    });
    await this.audit.write(actor.id, "showcase_reject", "showcases", id, { reason: dto.reason });
    return toPublic(updated);
  }

  /** 批量发布 / 下架 / 删除。含未成年人且未核验的公开限制与单体发布一致。 */
  async batch(actor: AuthUser, dto: ShowcaseBatchDto) {
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    // 一次批量取出全部目标行，按 id 建 Map，避免逐条 findFirst 的 N+1。
    const rows = await this.prisma.showcase.findMany({
      where: { id: { in: ids }, deletedAt: null },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) {
        skipped.push({ id, reason: "不存在" });
        continue;
      }
      if (
        dto.action === "publish" &&
        row.containsMinors &&
        row.consentStatus !== "verified" &&
        row.visibility === "internet_public"
      ) {
        skipped.push({ id, reason: "含未成年人且授权未核验，不得公开" });
        continue;
      }
      try {
        const data =
          dto.action === "delete"
            ? { deletedAt: new Date(), status: "pending_review" as const }
            : dto.action === "publish"
              ? publishData(row, actor.id)
              : // 下架：学生成果一并退回「未申请」，与单体下架口径一致。
                row.authorId
                ? { status: "pending_review" as const, publicRequest: "none" as const }
                : { status: "pending_review" as const };
        await this.prisma.showcase.update({ where: { id }, data });
        await this.audit.write(actor.id, `showcase_${dto.action}`, "showcases", id, {});
        succeeded += 1;
      } catch {
        skipped.push({ id, reason: "处理失败" });
      }
    }
    return { total: ids.length, succeeded, skipped };
  }

  /** 真删除：软删后从所有公开列表消失，不再只是下架。 */
  async remove(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const updated = await this.prisma.showcase.update({
      where: { id },
      data: { deletedAt: new Date(), status: "pending_review" },
    });
    await this.audit.write(actor.id, "showcase_delete", "showcases", id, {});
    return toPublic(updated);
  }

  // ------------------------------------------------------------------
  // V2.6.4 · 学生成果的「申请公开 → 审核 → 公开」链路
  //
  // 三个角色三条线：
  //  - 学生：只能对自己的成果发起 / 撤回公开申请；
  //  - 教师：只能审本班学生（teacher_classes → classId → users.class_id）的申请；
  //  - 管理员：能审全部，也能筛全部。
  //
  // 注意 publicRequestNote 这一列在三个阶段含义不同（库里只有一列）：
  //  申请中 = 学生写的申请说明（给审核人看）；
  //  驳回后 = 驳回原因（必填，直接展示给学生）；
  //  通过后 = 审核人留言（没写则保留学生的申请说明）。
  // ------------------------------------------------------------------

  /** 教师带的班级 id 列表。teacher_classes 是「老师带哪几个班」的权威事实。 */
  private async teacherClassIds(teacherId: string): Promise<string[]> {
    const rows = await this.prisma.teacherClass.findMany({
      where: { teacherId },
      select: { classId: true },
    });
    return rows.map((r) => r.classId);
  }

  /**
   * 学生发起「申请公开」。
   * 只有自己的成果能申请；已有待审申请或已通过时不给重复提交。
   */
  async requestPublic(actor: AuthUser, id: string, dto: RequestPublicDto) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    if (row.authorId !== actor.id) throw Errors.forbidden("只能申请公开自己的成果");
    if (row.publicRequest === "pending") throw Errors.conflict("公开申请正在审核中");
    if (row.publicRequest === "approved") {
      throw Errors.conflict("该成果已通过公开审核，无需重复申请");
    }
    const note = dto.note?.trim() || null;
    const updated = await this.prisma.showcase.update({
      where: { id },
      data: {
        publicRequest: "pending",
        publicRequestNote: note,
        publicRequestAt: new Date(),
        publicReviewedBy: null,
        publicReviewedAt: null,
      },
    });
    await this.audit.write(actor.id, "showcase_public_request", "showcases", id, { note });
    return toOwned(updated);
  }

  /** 学生撤回申请：仅 pending 可撤，撤回后回到「未申请」。 */
  async cancelPublicRequest(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    if (row.authorId !== actor.id) throw Errors.forbidden("只能撤回自己的公开申请");
    if (row.publicRequest !== "pending") throw Errors.conflict("当前没有待审核的公开申请");
    const updated = await this.prisma.showcase.update({
      where: { id },
      data: {
        publicRequest: "none",
        publicRequestNote: null,
        publicRequestAt: null,
        publicReviewedBy: null,
        publicReviewedAt: null,
      },
    });
    await this.audit.write(actor.id, "showcase_public_request_cancel", "showcases", id, {});
    return toOwned(updated);
  }

  /**
   * 审核列表 / 学生成果列表共用的筛选条件。
   *
   * 角色范围：
   *  - teacher → 只看 teacher_classes 里那几个班的学生（users.class_id 是权威字段，
   *    没有归班（class_id 为空）的学生老师看不到，管理员能看到）；
   *  - admin → 不加范围限制。
   */
  private async buildStaffWhere(
    actor: AuthUser,
    query: Record<string, string | undefined>,
    opts: { defaultRequest?: "none" | "pending" | "approved" | "rejected" } = {},
  ): Promise<Prisma.ShowcaseWhereInput> {
    const where: Prisma.ShowcaseWhereInput = { deletedAt: null, authorId: { not: null } };
    const authorConds: Prisma.UserWhereInput[] = [];

    if (actor.role === "teacher") {
      authorConds.push({ classId: { in: await this.teacherClassIds(actor.id) } });
    }

    const classId = optionalUuid(query.class_id, "班级");
    if (classId) authorConds.push({ classId });

    const className = query.class_name?.trim();
    if (className) {
      authorConds.push({
        OR: [
          { className: { contains: className, mode: "insensitive" } },
          { studentClass: { name: { contains: className, mode: "insensitive" } } },
        ],
      });
    }

    const authorId = optionalUuid(query.author_id, "作者");
    if (authorId) authorConds.push({ id: authorId });

    const authorName = query.author?.trim();
    if (authorName) authorConds.push({ name: { contains: authorName, mode: "insensitive" } });

    if (authorConds.length) where.author = { AND: authorConds };

    const publicRequest = pickEnum(query.public_request, PUBLIC_REQUESTS, "公开申请状态");
    if (publicRequest) where.publicRequest = publicRequest;
    else if (opts.defaultRequest) where.publicRequest = opts.defaultRequest;

    const visibility = pickEnum(query.visibility, VISIBILITIES, "可见性");
    if (visibility) where.visibility = visibility;

    const keyword = query.keyword?.trim();
    if (keyword) {
      where.OR = [
        { title: { contains: keyword, mode: "insensitive" } },
        { summary: { contains: keyword, mode: "insensitive" } },
      ];
    }

    return where;
  }

  /**
   * 待公开审核列表：默认只看 pending。
   * teacher 只返回本班学生的，admin 返回全部。
   */
  async listPublicReview(actor: AuthUser, query: Record<string, string | undefined>) {
    if (actor.role === "student") throw Errors.forbidden("仅教师与管理员可查看成果审核列表");
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where = await this.buildStaffWhere(actor, query, { defaultRequest: "pending" });
    const [items, total] = await Promise.all([
      this.prisma.showcase.findMany({
        where,
        orderBy: [{ publicRequestAt: "desc" }, { createdAt: "desc" }],
        skip,
        take: limit,
        include: { author: { select: AUTHOR_SELECT } },
      }),
      this.prisma.showcase.count({ where }),
    ]);
    return pageResult(items.map(toStaff), total, page, limit);
  }

  /**
   * 教师查看本班学生成果（全部，不只是待审核的）。
   * admin 看全部学生成果。两者都支持同样的筛选条件。
   */
  async listStudentShowcases(actor: AuthUser, query: Record<string, string | undefined>) {
    if (actor.role === "student") throw Errors.forbidden("仅教师与管理员可查看学生成果");
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where = await this.buildStaffWhere(actor, query);
    const [items, total] = await Promise.all([
      this.prisma.showcase.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { author: { select: AUTHOR_SELECT } },
      }),
      this.prisma.showcase.count({ where }),
    ]);
    return pageResult(items.map(toStaff), total, page, limit);
  }

  /**
   * 审核一条公开申请。
   * 只有 pending 能审；teacher 只能审本班学生的。
   * 通过 → publicRequest=approved 且 status=published，可见性按审核人给的档位落库；
   * 驳回 → publicRequest=rejected 并把原因写进 publicRequestNote（学生那边直接看得到）。
   */
  async reviewPublic(actor: AuthUser, id: string, dto: ReviewPublicDto) {
    if (actor.role === "student") throw Errors.forbidden("仅教师与管理员可审核成果公开申请");
    const row = await this.prisma.showcase.findFirst({
      where: { id, deletedAt: null },
      include: { author: { select: AUTHOR_SELECT } },
    });
    if (!row) throw Errors.notFound("成果不存在");
    if (!row.authorId) throw Errors.conflict("该成果不是学生发布的，没有公开申请");
    if (row.publicRequest !== "pending") throw Errors.conflict("该成果没有待审核的公开申请");

    if (actor.role === "teacher") {
      const classIds = await this.teacherClassIds(actor.id);
      const authorClassId = row.author?.classId ?? null;
      if (!authorClassId || !classIds.includes(authorClassId)) {
        throw Errors.forbidden("只能审核本班学生的成果公开申请");
      }
    }

    const note = dto.note?.trim() || null;
    const approve = dto.action === "approve";
    if (!approve && !note) throw Errors.validation("驳回必须填写原因");

    const visibility = approve ? dto.visibility ?? "school_only" : row.visibility;
    if (
      approve &&
      visibility === "internet_public" &&
      row.containsMinors &&
      row.consentStatus !== "verified"
    ) {
      throw Errors.conflict("含未成年人且授权未核验，不得公开到互联网");
    }

    const updated = await this.prisma.showcase.update({
      where: { id },
      data: approve
        ? {
            publicRequest: "approved",
            publicRequestNote: note ?? row.publicRequestNote,
            publicReviewedBy: actor.id,
            publicReviewedAt: new Date(),
            status: "published",
            visibility,
          }
        : {
            publicRequest: "rejected",
            publicRequestNote: note,
            publicReviewedBy: actor.id,
            publicReviewedAt: new Date(),
          },
    });
    await this.audit.write(actor.id, `showcase_public_${approve ? "approve" : "reject"}`, "showcases", id, {
      visibility,
      note,
    });
    return toStaff(updated);
  }
}
