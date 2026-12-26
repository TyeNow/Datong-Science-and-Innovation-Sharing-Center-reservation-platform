import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthUser } from "../../common/guards/auth.types";
import { Errors } from "../../common/errors/app-error";
import { pageResult, parsePage } from "../../common/utils/pagination";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_KEYS,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_KEYS,
  feedbackCategoryLabel,
  feedbackStatusLabel,
  type FeedbackCategoryKey,
  type FeedbackStatusKey,
} from "./feedback-presets";
import {
  CreateFeedbackDto,
  ReplyFeedbackDto,
  UpdateFeedbackStatusDto,
} from "./dto/feedback.dto";

const USER_SELECT = {
  id: true,
  name: true,
  role: true,
  principal: true,
  className: true,
  grade: true,
} as const;

const INCLUDE = {
  user: { select: USER_SELECT },
  replier: { select: { id: true, name: true } },
} as const;

type FeedbackRow = Prisma.FeedbackGetPayload<{ include: typeof INCLUDE }>;

@Injectable()
export class FeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  /** 分类与状态文案：前端据此渲染下拉与标签，不各自写死。 */
  categories() {
    return { items: FEEDBACK_CATEGORIES, statuses: FEEDBACK_STATUSES };
  }

  private toDto(row: FeedbackRow) {
    return {
      id: row.id,
      category: row.category,
      category_label: feedbackCategoryLabel(row.category),
      title: row.title,
      content: row.content,
      contact: row.contact,
      status: row.status,
      status_label: feedbackStatusLabel(row.status),
      reply: row.reply,
      replied_by: row.repliedBy,
      replied_by_name: row.replier?.name ?? null,
      replied_at: row.repliedAt,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      user: {
        id: row.user.id,
        name: row.user.name,
        role: row.user.role,
        principal: row.user.principal,
        class_or_group: row.user.className,
        grade: row.user.grade,
      },
    };
  }

  async create(actor: AuthUser, dto: CreateFeedbackDto) {
    const row = await this.prisma.feedback.create({
      data: {
        userId: actor.id,
        category: (dto.category ?? "other") as FeedbackCategoryKey,
        title: dto.title.trim(),
        content: dto.content.trim(),
        contact: dto.contact?.trim() || null,
      },
      include: INCLUDE,
    });
    return this.toDto(row);
  }

  /** 教师 / 学生只能看自己提交的反馈。 */
  async listMine(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    // 软删除的反馈只留在回收站，不再出现在提交人自己的列表里。
    const where: Prisma.FeedbackWhereInput = { userId: actor.id, deletedAt: null };
    if (query.status && FEEDBACK_STATUS_KEYS.includes(query.status)) {
      where.status = query.status as FeedbackStatusKey;
    }
    const [rows, total] = await Promise.all([
      this.prisma.feedback.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.feedback.count({ where }),
    ]);
    return pageResult(rows.map((r) => this.toDto(r)), total, page, limit);
  }

  /** 管理员接收全部反馈：支持状态 / 分类 / 关键词筛选。 */
  async listAll(query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    // 与其余业务模块一致：软删除的记录由回收站独占，管理端列表不再展示。
    const where: Prisma.FeedbackWhereInput = { deletedAt: null };
    if (query.status && FEEDBACK_STATUS_KEYS.includes(query.status)) {
      where.status = query.status as FeedbackStatusKey;
    }
    if (query.category && FEEDBACK_CATEGORY_KEYS.includes(query.category)) {
      where.category = query.category as FeedbackCategoryKey;
    }
    const q = query.q?.trim();
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { content: { contains: q, mode: "insensitive" } },
        { user: { name: { contains: q, mode: "insensitive" } } },
        { user: { principal: { contains: q, mode: "insensitive" } } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.feedback.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take: limit,
      }),
      this.prisma.feedback.count({ where }),
    ]);
    return pageResult(rows.map((r) => this.toDto(r)), total, page, limit);
  }

  /** 顶栏角标：未处理 = 待处理 + 处理中。 */
  async stats() {
    const grouped = await this.prisma.feedback.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {
      pending: 0,
      processing: 0,
      resolved: 0,
      closed: 0,
    };
    for (const g of grouped) counts[g.status] = g._count._all;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return {
      total,
      ...counts,
      unreplied: counts.pending + counts.processing,
    };
  }

  async detail(actor: AuthUser, id: string) {
    const row = await this.prisma.feedback.findUnique({ where: { id }, include: INCLUDE });
    // 非本人且非管理员、以及已软删除（仅存在于回收站）的反馈一律 404，
    // 避免通过枚举 id 窥探他人反馈或已删除内容。
    if (!row || row.deletedAt || (actor.role !== "admin" && row.userId !== actor.id)) {
      throw Errors.notFound("反馈不存在");
    }
    return this.toDto(row);
  }

  async reply(actor: AuthUser, id: string, dto: ReplyFeedbackDto) {
    // 已软删除的反馈在回收站中，不允许再回复。
    const exists = await this.prisma.feedback.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!exists) throw Errors.notFound("反馈不存在");
    const row = await this.prisma.feedback.update({
      where: { id },
      data: {
        reply: dto.reply.trim(),
        repliedBy: actor.id,
        repliedAt: new Date(),
        status: (dto.status ?? "resolved") as FeedbackStatusKey,
      },
      include: INCLUDE,
    });
    return this.toDto(row);
  }

  async setStatus(id: string, dto: UpdateFeedbackStatusDto) {
    // 已软删除的反馈在回收站中，不允许再改状态。
    const exists = await this.prisma.feedback.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!exists) throw Errors.notFound("反馈不存在");
    const row = await this.prisma.feedback.update({
      where: { id },
      data: { status: dto.status as FeedbackStatusKey },
      include: INCLUDE,
    });
    return this.toDto(row);
  }
}
