import { Injectable } from "@nestjs/common";
import sanitizeHtml from "sanitize-html";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { AuditService } from "../audit-logs/audit.service";
import { BLOCK_TYPES, CreateShowcaseDto, RejectShowcaseDto, ShowcaseBlock, UpdateShowcaseDto } from "./dto/showcase.dto";
import { ShowcaseBatchDto } from "./dto/showcase-batch.dto";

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
function cleanHtml(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const safe = sanitizeHtml(raw.slice(0, 60000), {
    allowedTags: [
      "p", "br", "h2", "h3", "h4", "blockquote", "strong", "em", "u", "s",
      "ul", "ol", "li", "a", "img", "hr", "code", "pre",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title"],
      p: ["class"],
    },
    allowedClasses: { p: ["rich-caption"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    nonTextTags: ["script", "style", "textarea", "option", "noscript", "iframe", "object"],
    transformTags: {
      a: (tag, attribs) => {
        const href = (attribs.href || "").trim();
        const ok = /^(https?:\/\/|mailto:|\/)/i.test(href);
        return {
          tagName: tag,
          attribs: ok
            ? { ...attribs, href, rel: "noopener noreferrer", target: "_blank" }
            : { ...attribs, href: "" },
        };
      },
      img: (tag, attribs) => {
        const src = (attribs.src || "").trim();
        const ok = /^(https?:\/\/|\/)/i.test(src);
        return { tagName: tag, attribs: ok ? { ...attribs, src } : { ...attribs, src: "" } };
      },
    },
  }).trim();
  return safe;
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
};

function toPublic(row: ShowcaseRow) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    content: row.content,
    body_html: row.bodyHtml ?? "",
    blocks: cleanBlocks(row.blocks),
    cover_storage_key: row.coverStorageKey,
    author_id: row.authorId ?? null,
    status: row.status,
    visibility: row.visibility,
    contains_minors: row.containsMinors,
    consent_status: row.consentStatus,
    published_at: row.createdAt,
  };
}

@Injectable()
export class ShowcasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 公开列表只出已发布；后台管理列表（includeUnpublished）需要看到草稿/待审/下架条目。 */
  async list(query: Record<string, string | undefined>, includeUnpublished = false) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.ShowcaseWhereInput = { deletedAt: null };
    if (!includeUnpublished) where.status = "published";
    const [items, total] = await Promise.all([
      this.prisma.showcase.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit }),
      this.prisma.showcase.count({ where }),
    ]);
    return pageResult(items.map(toPublic), total, page, limit);
  }

  /**
   * 学生「我发布的成果」：只看自己 author_id 的条目，含未生效状态，便于学生确认提交结果。
   * 默认按时间倒序，与公开列表口径一致。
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
    return pageResult(items.map(toPublic), total, page, limit);
  }

  /** 学生读取自己发布的某条成果；不是自己的直接 404，不泄露存在性。 */
  async detailOwned(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({
      where: { id, deletedAt: null, authorId: actor.id },
    });
    if (!row) throw Errors.notFound("成果不存在");
    return toPublic(row);
  }

  /** 博客详情页：仅已发布且互联网公开、授权合规的条目可被匿名访问。 */
  async detail(id: string) {
    const row = await this.prisma.showcase.findFirst({
      where: { id, deletedAt: null, status: "published" },
    });
    if (!row || row.visibility !== "internet_public") throw Errors.notFound("成果不存在");
    if (row.containsMinors && row.consentStatus !== "verified") {
      throw Errors.notFound("成果不存在");
    }
    return toPublic(row);
  }

  async create(dto: CreateShowcaseDto) {
    const row = await this.prisma.showcase.create({
      data: {
        title: dto.title,
        summary: dto.summary,
        content: dto.content,
        bodyHtml: cleanHtml(dto.body_html) ?? null,
        blocks: cleanBlocks(dto.blocks),
        coverStorageKey: dto.cover_storage_key,
        // 口径：成果默认公开到互联网。含未成年人且未核验的，publish() 会拦下。
        visibility: dto.visibility || "internet_public",
        containsMinors: dto.contains_minors || false,
        consentStatus: dto.consent_status || "unverified",
      },
    });
    return toPublic(row);
  }

  /**
   * 学生自助发布（V2.3 补齐 F1「发布免审」）。
   *
   * 与管理员创建的关键差别：
   *  - 归属人写死为发布者本人；
   *  - 状态直接 published（免审生效），但可见性强制 school_only；
   *  - 涉及未成年人时授权状态一律 not_applicable 由管理员核定，学生无法自行置为 verified，
   *    因此学生成果永远不会因为「自己勾了已核验」而外网公开。
   */
  async createByStudent(actor: AuthUser, dto: CreateShowcaseDto) {
    const row = await this.prisma.showcase.create({
      data: {
        title: dto.title,
        summary: dto.summary,
        content: dto.content,
        bodyHtml: cleanHtml(dto.body_html) ?? null,
        blocks: cleanBlocks(dto.blocks),
        coverStorageKey: dto.cover_storage_key,
        authorId: actor.id,
        status: "published",
        // 学生只能发到校内，外网公开必须由管理员在后台改可见性
        visibility: "school_only",
        containsMinors: dto.contains_minors ?? true,
        consentStatus: "unverified",
      },
    });
    await this.audit.write(actor.id, "showcase_student_publish", "showcases", row.id, {
      visibility: "school_only",
      status: "published",
    });
    return toPublic(row);
  }

  /** 后台编辑博客：标题、摘要、正文、图文块、封面、可见性。 */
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
      data: { status: "published" },
    });
    await this.audit.write(actor.id, "showcase_publish", "showcases", id, {});
    return toPublic(updated);
  }

  async unpublish(actor: AuthUser, id: string) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const updated = await this.prisma.showcase.update({
      where: { id },
      data: { status: "pending_review" },
    });
    await this.audit.write(actor.id, "showcase_unpublish", "showcases", id, {});
    return toPublic(updated);
  }

  async reject(actor: AuthUser, id: string, dto: RejectShowcaseDto) {
    const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("成果不存在");
    const updated = await this.prisma.showcase.update({
      where: { id },
      data: { status: "rejected" },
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
    for (const id of ids) {
      const row = await this.prisma.showcase.findFirst({ where: { id, deletedAt: null } });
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
            : { status: (dto.action === "publish" ? "published" : "pending_review") as "published" | "pending_review" };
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
}
