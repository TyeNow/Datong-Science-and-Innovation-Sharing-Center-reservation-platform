import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { cleanRichTextForStore } from "../../common/utils/rich-text";
import { AuditService } from "../audit-logs/audit.service";
import { UploadsService } from "../uploads/uploads.service";
import { SaveActivityNoticeDto, SubmitActivityDto } from "./dto/activity.dto";
import {
  ActivityState,
  Visibility,
  canStudentSubmit,
  requireTransition,
  visibleStatuses,
  visibleVisibility,
} from "./activity-visibility";

const NOTICE_SELECT = {
  id: true,
  title: true,
  content: true,
  visibility: true,
  status: true,
  deadlineAt: true,
  attachments: true,
  createdById: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  _count: { select: { submissions: { where: { deletedAt: null } } } },
} as const;

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly uploads: UploadsService,
  ) {}

  private toNotice(row: {
    id: string;
    title: string;
    content: string;
    visibility: string;
    status: string;
    deadlineAt: Date | null;
    attachments: string[];
    createdById: string;
    publishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    _count?: { submissions: number };
  }) {
    return {
      id: row.id,
      title: row.title,
      content: row.content,
      visibility: row.visibility,
      status: row.status,
      deadline_at: row.deadlineAt,
      attachments: row.attachments,
      created_by: row.createdById,
      published_at: row.publishedAt,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      submitted_count: row._count?.submissions ?? 0,
      can_submit: false,
    };
  }

  /** 列表：按角色隔离可见性；学生/教师只见已发布，管理员全见。 */
  async listVisible(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const vis = visibleVisibility(actor.role);
    const statuses = visibleStatuses(actor.role);
    if (vis.length === 0) throw Errors.forbidden("当前角色不可浏览活动通知");

    const where: Prisma.ActivityNoticeWhereInput = {
      deletedAt: null,
      visibility: { in: vis as never },
      status: { in: statuses as never },
    };
    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: "insensitive" } },
        { content: { contains: query.q, mode: "insensitive" } },
      ];
    }
    if (query.visibility) {
      const requested = query.visibility as Visibility;
      if (!vis.includes(requested)) throw Errors.forbidden("无权查看该可见范围的活动");
      where.visibility = requested as never;
    }
    if (query.status) {
      const requested = query.status as ActivityState;
      if (!statuses.includes(requested)) throw Errors.forbidden("无权查看该状态的活动");
      where.status = requested as never;
    }

    const [rows, total] = await Promise.all([
      this.prisma.activityNotice.findMany({
        where,
        select: NOTICE_SELECT,
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        skip,
        take: limit,
      }),
      this.prisma.activityNotice.count({ where }),
    ]);
    const now = new Date();
    return pageResult(
      rows.map((row) => {
        const dto = this.toNotice(row);
        dto.can_submit = canStudentSubmit(
          actor.role,
          row.visibility as Visibility,
          row.status as ActivityState,
          row.deadlineAt,
          now,
        );
        return dto;
      }),
      total,
      page,
      limit,
    );
  }

  /** 详情：同样按角色隔离；返回 can_submit 供前端决定是否显示提交表单。 */
  async detail(actor: AuthUser, id: string) {
    const row = await this.prisma.activityNotice.findFirst({
      where: { id, deletedAt: null },
      select: NOTICE_SELECT,
    });
    if (!row) throw Errors.notFound("活动通知不存在");
    const vis = visibleVisibility(actor.role);
    if (!vis.includes(row.visibility as Visibility)) throw Errors.forbidden("无权查看该活动通知");
    const statuses = visibleStatuses(actor.role);
    if (!statuses.includes(row.status as ActivityState)) throw Errors.notFound("活动通知不存在");

    const dto = this.toNotice(row);
    dto.can_submit = canStudentSubmit(
      actor.role,
      row.visibility as Visibility,
      row.status as ActivityState,
      row.deadlineAt,
    );
    // 学生看自己的提交；管理员在提交记录接口统一查看
    if (actor.role === "student") {
      const mine = await this.prisma.activitySubmission.findFirst({
        where: { noticeId: id, studentId: actor.id, deletedAt: null },
        select: {
          id: true,
          workTitle: true,
          direction: true,
          description: true,
          contact: true,
          attachments: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      return {
        ...dto,
        mine: mine
          ? {
              id: mine.id,
              work_title: mine.workTitle,
              direction: mine.direction,
              description: mine.description,
              contact: mine.contact,
              attachments: mine.attachments,
              created_at: mine.createdAt,
              updated_at: mine.updatedAt,
            }
          : null,
      };
    }
    return dto;
  }

  /** 管理员创建通知：正文服务端清洗，落草稿。 */
  async create(actor: AuthUser, dto: SaveActivityNoticeDto) {
    const deadline = this.parseDeadline(dto.deadline_at);
    const row = await this.prisma.activityNotice.create({
      data: {
        title: dto.title.trim(),
        content: cleanRichTextForStore(dto.content),
        visibility: dto.visibility as never,
        status: "draft",
        deadlineAt: deadline,
        attachments: dto.attachments ?? [],
        createdById: actor.id,
      },
      select: NOTICE_SELECT,
    });
    await this.audit.write(actor.id, "activity_notice_create", "activity_notices", row.id, {
      title: row.title,
      visibility: row.visibility,
    });
    return this.toNotice(row);
  }

  /** 管理员编辑通知。已发布内容被修改后退回草稿，需重新发布才生效（与教程文案口径一致）。 */
  async update(actor: AuthUser, id: string, dto: SaveActivityNoticeDto) {
    const row = await this.prisma.activityNotice.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("活动通知不存在");
    const nextStatus = row.status === "published" ? "draft" : row.status;
    const updated = await this.prisma.activityNotice.update({
      where: { id },
      data: {
        title: dto.title.trim(),
        content: cleanRichTextForStore(dto.content),
        visibility: dto.visibility as never,
        deadlineAt: this.parseDeadline(dto.deadline_at),
        attachments: dto.attachments ?? [],
        status: nextStatus as never,
        publishedAt: nextStatus === "draft" ? null : row.publishedAt,
      },
      select: NOTICE_SELECT,
    });
    await this.audit.write(actor.id, "activity_notice_update", "activity_notices", id, {
      title: dto.title,
      visibility: dto.visibility,
      status_changed: nextStatus !== row.status,
    });
    return this.toNotice(updated);
  }

  /** 状态流转：draft→published→off_shelf→published，非法流转抛 409。 */
  async changeStatus(actor: AuthUser, id: string, to: string) {
    const row = await this.prisma.activityNotice.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("活动通知不存在");
    const from = row.status as ActivityState;
    requireTransition(from, to as ActivityState);
    const updated = await this.prisma.activityNotice.update({
      where: { id },
      data: {
        status: to as never,
        publishedAt: to === "published" ? new Date() : row.publishedAt,
      },
      select: NOTICE_SELECT,
    });
    await this.audit.write(actor.id, "activity_notice_status", "activity_notices", id, {
      from,
      to,
    });
    return this.toNotice(updated);
  }

  /** 管理员软删除通知。 */
  async remove(actor: AuthUser, id: string) {
    const row = await this.prisma.activityNotice.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("活动通知不存在");
    await this.prisma.activityNotice.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.write(actor.id, "activity_notice_delete", "activity_notices", id, {
      title: row.title,
    });
    return { ok: true };
  }

  /** 学生提交参赛信息：校验可见性+已发布+未过期，单次，数据库部分唯一索引兜底。 */
  async submit(actor: AuthUser, noticeId: string, dto: SubmitActivityDto) {
    const notice = await this.prisma.activityNotice.findFirst({
      where: { id: noticeId, deletedAt: null },
      select: { visibility: true, status: true, deadlineAt: true, title: true },
    });
    if (!notice) throw Errors.notFound("活动通知不存在");
    if (
      !canStudentSubmit(
        actor.role,
        notice.visibility as Visibility,
        notice.status as ActivityState,
        notice.deadlineAt,
      )
    ) {
      throw Errors.forbidden("当前活动不可提交，请确认活动状态与提交期限");
    }
    try {
      const row = await this.prisma.activitySubmission.create({
        data: {
          noticeId,
          studentId: actor.id,
          workTitle: dto.work_title.trim(),
          direction: dto.direction.trim(),
          description: dto.description.trim(),
          contact: dto.contact?.trim() || null,
          attachments: dto.attachments ?? [],
        },
      });
      await this.audit.write(actor.id, "activity_submission_create", "activity_submissions", row.id, {
        notice_id: noticeId,
      });
      return { id: row.id, status: "submitted", message: "参赛信息已提交" };
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") {
        throw Errors.conflict("你已提交过该活动，请编辑已有提交或先删除", "ALREADY_SUBMITTED");
      }
      throw err;
    }
  }

  /** 学生编辑自己的提交。 */
  async updateSubmission(actor: AuthUser, noticeId: string, dto: SubmitActivityDto) {
    const row = await this.prisma.activitySubmission.findFirst({
      where: { noticeId, studentId: actor.id, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw Errors.notFound("未找到你的提交记录");
    const updated = await this.prisma.activitySubmission.update({
      where: { id: row.id },
      data: {
        workTitle: dto.work_title.trim(),
        direction: dto.direction.trim(),
        description: dto.description.trim(),
        contact: dto.contact?.trim() || null,
        attachments: dto.attachments ?? [],
      },
    });
    await this.audit.write(actor.id, "activity_submission_update", "activity_submissions", row.id, {
      notice_id: noticeId,
    });
    return { id: updated.id, status: "submitted", message: "参赛信息已更新" };
  }

  /** 学生软删除自己的提交；删除后可重新提交。 */
  async removeSubmission(actor: AuthUser, noticeId: string) {
    const row = await this.prisma.activitySubmission.findFirst({
      where: { noticeId, studentId: actor.id, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw Errors.notFound("未找到你的提交记录");
    await this.prisma.activitySubmission.update({
      where: { id: row.id },
      data: { deletedAt: new Date() },
    });
    await this.audit.write(actor.id, "activity_submission_delete", "activity_submissions", row.id, {
      notice_id: noticeId,
    });
    return { ok: true };
  }

  /** 管理员查看提交记录：按活动/学生/关键字筛选，分页。 */
  async listSubmissions(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.ActivitySubmissionWhereInput = { deletedAt: null };
    if (query.notice_id) where.noticeId = query.notice_id;
    if (query.student_id) where.studentId = query.student_id;
    if (query.q) {
      where.OR = [
        { workTitle: { contains: query.q, mode: "insensitive" } },
        { direction: { contains: query.q, mode: "insensitive" } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.activitySubmission.findMany({
        where,
        select: {
          id: true,
          noticeId: true,
          studentId: true,
          workTitle: true,
          direction: true,
          description: true,
          contact: true,
          attachments: true,
          createdAt: true,
          updatedAt: true,
          student: { select: { id: true, name: true, principal: true, className: true } },
          notice: { select: { id: true, title: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.activitySubmission.count({ where }),
    ]);
    return pageResult(
      rows.map((r) => ({
        id: r.id,
        notice_id: r.noticeId,
        notice_title: r.notice.title,
        student_id: r.studentId,
        student_name: r.student.name,
        student_principal: r.student.principal,
        class_name: r.student.className,
        work_title: r.workTitle,
        direction: r.direction,
        description: r.description,
        contact: r.contact,
        attachments: r.attachments,
        created_at: r.createdAt,
        updated_at: r.updatedAt,
      })),
      total,
      page,
      limit,
    );
  }

  /** 管理员删除提交记录（软删除）。 */
  async removeSubmissionByAdmin(actor: AuthUser, id: string) {
    const row = await this.prisma.activitySubmission.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("提交记录不存在");
    await this.prisma.activitySubmission.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.write(actor.id, "activity_submission_admin_delete", "activity_submissions", id, {
      notice_id: row.noticeId,
    });
    return { ok: true };
  }

  /** 通知附件下载：按通知可见性放行，学生可下载实验员挂的参赛表格。 */
  async downloadNoticeFile(actor: AuthUser, noticeId: string, key: string) {
    const notice = await this.prisma.activityNotice.findFirst({
      where: { id: noticeId, deletedAt: null },
      select: { visibility: true, status: true, attachments: true },
    });
    if (!notice) throw Errors.notFound("活动通知不存在");
    const vis = visibleVisibility(actor.role);
    const statuses = visibleStatuses(actor.role);
    if (!vis.includes(notice.visibility as Visibility) || !statuses.includes(notice.status as ActivityState)) {
      throw Errors.forbidden("无权下载该附件");
    }
    if (!notice.attachments.includes(key)) throw Errors.notFound("附件不存在");
    const { buffer, contentType } = await this.uploads.read(key, true);
    return { buffer, contentType, fileName: "attachment" };
  }

  /** 管理员下载参赛附件：私密提交，仅管理员可取。 */
  async downloadAttachment(actor: AuthUser, key: string) {
    // key 的 UUID 校验与存在性由 uploads.read 负责；这里只做权限收口
    const media = await this.prisma.mediaObject.findUnique({ where: { storageKey: key } });
    if (!media) throw Errors.notFound("附件不存在");
    const ownedBySubmission = await this.prisma.activitySubmission.findFirst({
      where: { attachments: { has: key }, deletedAt: null },
      select: { id: true },
    });
    const ownedByNotice = await this.prisma.activityNotice.findFirst({
      where: { attachments: { has: key }, deletedAt: null },
      select: { id: true },
    });
    if (!ownedBySubmission && !ownedByNotice) throw Errors.notFound("附件不存在");
    return this.uploads.read(key, true);
  }

  private parseDeadline(value?: string | null): Date | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw Errors.validation("截止格式不合法");
    return date;
  }
}
