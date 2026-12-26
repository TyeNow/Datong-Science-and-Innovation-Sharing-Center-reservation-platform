import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../audit-logs/audit.service";
import { MailNotifier } from "../mail/mail-notifier";
import { CreateDeletionRequestDto, ReviewDeletionRequestDto } from "./showcase-deletion.dto";

type Row = Record<string, unknown>;
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * V2.2 · 成果删除申请审核流（F 组）
 *
 * 口径（用户 22 组问答锁定）：
 *  - 学生端「成果」入口保留、发布免审；**只有删除成果要提交申请**；
 *  - 已产生的成果数据全部保留，不因本次改造清理；
 *  - 删除申请由老师 / 实验员 / 管理员任一审核，通过后成果才真正软删；
 *  - 软删沿用 C 组统一回收站：删除前整行快照入 v2_recycle_bin、写 v2_deletion_audit，
 *    因此可以从回收站一键恢复。
 *
 * 角色字典里只有 admin / teacher / student，实验员归在 admin/teacher 一侧，
 * 所以审核权限取「非学生」即可覆盖老师、实验员、管理员三种身份。
 */
@Injectable()
export class ShowcaseDeletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mailer: MailNotifier,
  ) {}

  /**
   * 通知所有老师与管理员：有一条成果删除申请待审。
   * 系统里没有「班级 → 老师」的绑定表，所以老师全员收（实验老师就那几位），
   * 管理员必收；dedupeKey 保证同一成果重复提交不会刷屏。
   */
  private async notifyReviewers(showcaseId: string, showcaseTitle: string): Promise<void> {
    const reviewers = await this.prisma.user.findMany({
      where: { role: { in: ["admin", "teacher"] }, status: "active", deletedAt: null },
      select: { id: true },
    });
    for (const r of reviewers) {
      await this.prisma.notification
        .create({
          data: {
            userId: r.id,
            event: "showcase_deletion_pending",
            resourceType: "showcase_deletion",
            resourceId: showcaseId,
            dedupeKey: `${r.id}:showcase_deletion_pending:${showcaseId}`,
            title: "待审成果删除申请",
            body: `《${showcaseTitle.slice(0, 60)}》有一条删除申请等待审核`,
          },
        })
        .catch(() => undefined);
    }
  }

  /** 审核结果：站内通知申请人 + 邮件（邮件通道不可用时静默降级）。 */
  private async notifyRequester(
    requesterId: string,
    showcaseId: string,
    showcaseTitle: string,
    requestId: string,
    approved: boolean,
    detail: string,
  ): Promise<void> {
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      select: { name: true },
    });
    await this.prisma.notification
      .create({
        data: {
          userId: requesterId,
          event: approved ? "showcase_deletion_approved" : "showcase_deletion_rejected",
          resourceType: "showcase_deletion",
          resourceId: showcaseId,
          dedupeKey: `${requesterId}:showcase_deletion_${approved ? "approved" : "rejected"}:${requestId}`,
          title: approved ? "成果删除申请已通过" : "成果删除申请未通过",
          body: `《${showcaseTitle.slice(0, 60)}》：${detail}`,
        },
      })
      .catch(() => undefined);
    void this.mailer.notifyShowcaseDeletion({
      applicantId: requesterId,
      applicant: requester?.name ?? "同学",
      showcaseTitle,
      approved,
      detail,
    });
  }

  /** 提交删除申请。同一成果同时只允许一条待审申请（库里有部分唯一索引兜底）。 */
  async submit(actor: AuthUser, dto: CreateDeletionRequestDto) {
    const showcase = await this.prisma.showcase.findFirst({
      where: { id: dto.showcase_id, deletedAt: null },
      // V2.7.13 · 学生只能对自己名下的成果发起删除申请；带上 authorId 做归属校验。
      select: { id: true, title: true, authorId: true },
    });
    if (!showcase) throw Errors.notFound("成果不存在或已删除");
    // V2.7.13 · 此前缺这道校验，学生可拿他人成果 id 提交删除申请，审核通过后误删他人成果。
    // 教师 / 管理员代学生提交不受限（他们的职责就是管理成果）。
    if (actor.role === "student" && showcase.authorId !== actor.id) {
      throw Errors.forbidden("只能申请删除自己名下的成果");
    }

    const pending = await this.prisma.showcaseDeletionRequest.findFirst({
      where: { showcaseId: dto.showcase_id, status: "pending" },
      select: { id: true, reason: true },
    });
    if (pending) {
      // 已有待审申请：不新增记录，把本次理由并入原申请（口径：合并到原申请）。
      const merged = [pending.reason, dto.reason?.trim()]
        .filter(Boolean)
        .join("\n")
        .slice(0, 1000);
      await this.prisma.showcaseDeletionRequest.update({
        where: { id: pending.id },
        data: { reason: merged || null },
      });
      await this.audit.write(actor.id, "showcase_deletion_request_merge", "showcases", showcase.id, {
        request_id: pending.id,
        title: showcase.title,
      });
      await this.notifyReviewers(showcase.id, showcase.title);
      return {
        id: pending.id,
        status: "pending",
        merged: true,
        message: "该成果已有待审核的删除申请，本次理由已合并进原申请，无需重复提交。",
      };
    }

    const row = await this.prisma.showcaseDeletionRequest.create({
      data: {
        showcaseId: dto.showcase_id,
        requesterId: actor.id,
        reason: dto.reason?.trim() || null,
        status: "pending",
      },
    });
    await this.audit.write(actor.id, "showcase_deletion_request", "showcases", showcase.id, {
      request_id: row.id,
      title: showcase.title,
      reason: row.reason,
    });
    await this.notifyReviewers(showcase.id, showcase.title);
    return {
      id: row.id,
      status: row.status,
      merged: false,
      message: "删除申请已提交，等待老师 / 实验员 / 管理员审核；审核通过前成果仍正常展示。",
    };
  }

  /** 列表：学生只看自己提交的；老师/管理员默认看全量，可 ?mine=1 收窄。 */
  async list(actor: AuthUser, q: Record<string, string | undefined>) {
    const status = ["pending", "approved", "rejected"].includes(q.status ?? "")
      ? q.status!
      : null;
    const mine = actor.role === "student" || q.mine === "1";
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT r.id::text, r.showcase_id::text, r.reason, r.status, r.review_note,
             r.created_at, r.reviewed_at,
             s.title AS showcase_title, s.status AS showcase_status,
             u.name AS requester_name, u.class_name AS requester_class,
             rv.name AS reviewer_name
        FROM showcase_deletion_requests r
        LEFT JOIN showcases s ON s.id = r.showcase_id
        LEFT JOIN users u ON u.id = r.requester_id
        LEFT JOIN users rv ON rv.id = r.reviewed_by
       WHERE 1 = 1
         ${status ? Prisma.sql`AND r.status = ${status}` : Prisma.empty}
         ${mine ? Prisma.sql`AND r.requester_id = ${actor.id}::uuid` : Prisma.empty}
       ORDER BY r.created_at DESC
       LIMIT 200
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id),
        showcase_id: str(r.showcase_id),
        showcase_title: str(r.showcase_title),
        showcase_status: str(r.showcase_status),
        reason: r.reason ?? null,
        status: str(r.status),
        review_note: r.review_note ?? null,
        requester_name: str(r.requester_name),
        requester_class: str(r.requester_class),
        reviewer_name: str(r.reviewer_name),
        created_at: r.created_at,
        reviewed_at: r.reviewed_at,
      })),
      total: rows.length,
    };
  }

  /** 某条成果当前是否有待审删除申请，供学生页显示状态。 */
  async pendingFor(actor: AuthUser, showcaseId: string) {
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT r.id::text, r.status, r.created_at
        FROM showcase_deletion_requests r
       WHERE r.showcase_id = ${showcaseId}::uuid
         AND r.status = 'pending'
         ${actor.role === "student" ? Prisma.sql`AND r.requester_id = ${actor.id}::uuid` : Prisma.empty}
       LIMIT 1
    `);
    return { pending: rows.length > 0, request: rows[0] ?? null };
  }

  /** 取成果标题（用于通知文案）。 */
  private async titleOf(showcaseId: string): Promise<string> {
    const row = await this.prisma.showcase.findUnique({
      where: { id: showcaseId },
      select: { title: true },
    });
    return row?.title ?? "（成果）";
  }

  /**
   * 审核。通过时在同一事务里完成：
   *   锁定申请 → 取成果整行快照 → 写回收站与删除审计 → 软删成果 → 标记申请通过。
   * 任一步失败整体回滚，不会出现「申请通过了但成果还在」或反过来。
   */
  async review(actor: AuthUser, id: string, dto: ReviewDeletionRequestDto) {
    if (actor.role === "student") {
      throw Errors.forbidden("仅老师 / 实验员 / 管理员可审核成果删除申请");
    }
    const approve = dto.action === "approve";
    const note = dto.note?.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Row[]>(Prisma.sql`
        SELECT id::text, showcase_id::text, status, requester_id::text
          FROM showcase_deletion_requests
         WHERE id = ${id}::uuid
         FOR UPDATE
      `);
      const req = locked[0];
      if (!req) throw Errors.notFound("删除申请不存在");
      if (str(req.status, 16) !== "pending") throw Errors.conflict("该申请已审核，请勿重复操作");

      const showcaseId = str(req.showcase_id);

      if (!approve) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE showcase_deletion_requests
             SET status = 'rejected', reviewed_by = ${actor.id}::uuid,
                 reviewed_at = now(), review_note = ${note}, updated_at = now()
           WHERE id = ${id}::uuid
        `);
        await this.audit.write(actor.id, "showcase_deletion_reject", "showcases", showcaseId, {
          request_id: id,
          note,
        }, tx);
        await tx.notification.updateMany({
          where: {
            resourceType: "showcase_deletion",
            resourceId: showcaseId,
            event: "showcase_deletion_pending",
            resolvedAt: null,
          },
          data: { resolvedAt: new Date(), readAt: new Date() },
        });
        const title = await this.titleOf(showcaseId);
        await this.notifyRequester(
          str(req.requester_id),
          showcaseId,
          title,
          id,
          false,
          note ? `审核意见：${note}` : "申请未通过，成果继续正常展示。",
        );
        return { ok: true, status: "rejected", message: "已驳回删除申请，成果保留" };
      }

      const snapshots = await tx.$queryRaw<Row[]>(Prisma.sql`
        SELECT * FROM showcases WHERE id = ${showcaseId}::uuid AND deleted_at IS NULL
      `);
      const snapshot = snapshots[0];
      if (!snapshot) throw Errors.conflict("成果已不存在或已删除，无法重复删除");

      const title = String(snapshot.title ?? "").slice(0, 200);
      const payload = JSON.stringify(snapshot);

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_recycle_bin (module, resource_id, title, payload, actor_id, actor_name)
        VALUES ('showcases', ${showcaseId}::uuid, ${title}, ${payload}::jsonb,
                ${actor.id}::uuid, ${actor.name})
      `);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_deletion_audit (actor_id, actor_name, module, resource_id, title, mode)
        VALUES (${actor.id}::uuid, ${actor.name}, 'showcases',
                ${showcaseId}::uuid, ${title}, 'soft')
      `);
      await tx.$executeRaw(Prisma.sql`
        UPDATE showcases
           SET deleted_at = now(), status = 'pending_review', updated_at = now()
         WHERE id = ${showcaseId}::uuid AND deleted_at IS NULL
      `);
      await tx.$executeRaw(Prisma.sql`
        UPDATE showcase_deletion_requests
           SET status = 'approved', reviewed_by = ${actor.id}::uuid,
               reviewed_at = now(), review_note = ${note}, updated_at = now()
         WHERE id = ${id}::uuid
      `);
      await this.audit.write(actor.id, "showcase_deletion_approve", "showcases", showcaseId, {
        request_id: id,
        note,
        requester_id: str(req.requester_id),
      }, tx);
      await tx.notification.updateMany({
        where: {
          resourceType: "showcase_deletion",
          resourceId: showcaseId,
          event: "showcase_deletion_pending",
          resolvedAt: null,
        },
        data: { resolvedAt: new Date(), readAt: new Date() },
      });
      await this.notifyRequester(
        str(req.requester_id),
        showcaseId,
        title,
        id,
        true,
        note ? `审核意见：${note}` : "删除申请已通过。",
      );

      return { ok: true, status: "approved", message: "删除申请已通过，成果已移入回收站，可随时恢复" };
    });
  }
}
