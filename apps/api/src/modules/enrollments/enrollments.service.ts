import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requestHash } from "../../common/utils/hash";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { AuditService } from "../audit-logs/audit.service";
import { EnrollDto } from "../courses/dto/course.dto";

function enrollPublic(row: {
  id: string;
  courseId: string;
  userId: string;
  status: string;
  note: string | null;
}) {
  return {
    id: row.id,
    course_id: row.courseId,
    user_id: row.userId,
    status: row.status,
    note: row.note,
  };
}

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idem: IdempotencyService,
    private readonly notes: NotificationsRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * 报名名单（openapi §/courses/{id}/enrollments）。
   * 管理员 / 教师看全部；学生只看自己——学生端「活动」页用它判断本人是否已报名，
   * 不能把其他学生的报名信息下发到浏览器。
   */
  async list(actor: AuthUser, courseId: string, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    // 软删除的报名只留在回收站，不再出现在报名名单里（与其余模块约定一致）。
    const where: Prisma.EnrollmentWhereInput = { courseId, deletedAt: null };
    if (actor.role === "student") where.userId = actor.id;
    const [items, total] = await Promise.all([
      this.prisma.enrollment.findMany({
        where,
        orderBy: { createdAt: "asc" },
        skip,
        take: limit,
      }),
      this.prisma.enrollment.count({ where }),
    ]);
    return pageResult(items.map(enrollPublic), total, page, limit);
  }

  async enroll(actor: AuthUser, courseId: string, dto: EnrollDto) {
    if (actor.role !== "student") throw Errors.forbidden();
    const endpoint = `POST /courses/${courseId}/enrollments`;
    const hash = requestHash("POST", `/api/v1/courses/${courseId}/enrollments`, dto);
    return this.prisma.$transaction(async (tx) => {
      const began = await this.idem.begin(tx, actor.id, dto.client_token, endpoint, hash);
      if (began.kind === "replay") return began.body;
      const now = new Date();
      const course = await tx.course.findFirst({ where: { id: courseId, deletedAt: null } });
      if (!course) throw Errors.notFound("课程不存在");
      if (
        course.status !== "published" ||
        !(course.signupOpenAt <= now && now < course.signupCloseAt)
      ) {
        throw Errors.conflict("不在报名窗口");
      }
      const cas = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE courses
        SET enrolled_count = enrolled_count + 1
        WHERE id = ${courseId}::uuid
          AND deleted_at IS NULL
          AND status = 'published'
          AND enrolled_count < capacity
        RETURNING id
      `;
      try {
        if (cas.length === 1) {
          const row = await tx.enrollment.create({
            data: {
              courseId,
              userId: actor.id,
              status: "enrolled",
              note: dto.note,
            },
          });
          await this.notes.insertIgnore(tx, {
            userId: actor.id,
            event: "enrolled",
            resourceType: "enrollment",
            resourceId: row.id,
            dedupeKey: `${actor.id}:enrolled:enrollment:${row.id}`,
            title: "报名成功",
            body: course.title,
          });
          const body = enrollPublic(row);
          await this.idem.complete(tx, actor.id, dto.client_token, 201, body, {
            type: "enrollment",
            id: row.id,
          });
          return body;
        }
        const row = await tx.enrollment.create({
          data: {
            courseId,
            userId: actor.id,
            status: "waitlisted",
            note: dto.note,
          },
        });
        await this.notes.insertIgnore(tx, {
          userId: actor.id,
          event: "waitlisted",
          resourceType: "enrollment",
          resourceId: row.id,
          dedupeKey: `${actor.id}:waitlisted:enrollment:${row.id}`,
          title: "已进入候补",
          body: course.title,
        });
        const body = enrollPublic(row);
        await this.idem.complete(tx, actor.id, dto.client_token, 201, body, {
          type: "enrollment",
          id: row.id,
        });
        return body;
      } catch (err) {
        const mapped = mapPgError(err);
        if (mapped) {
          const body = { code: mapped.code, data: mapped.data, message: mapped.message };
          await this.idem.complete(tx, actor.id, dto.client_token, 409, body);
          throw mapped;
        }
        throw err;
      }
    });
  }

  async cancel(
    actor: AuthUser,
    courseId: string,
    enrollmentId: string,
    reason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.enrollment.findFirst({
        where: { id: enrollmentId, courseId, deletedAt: null },
      });
      if (!row) throw Errors.notFound("报名不存在");
      const course = await tx.course.findFirst({ where: { id: courseId, deletedAt: null } });
      if (!course) throw Errors.notFound("课程不存在");
      if (actor.role === "student") {
        if (row.userId !== actor.id) throw Errors.forbidden();
        const boundary = new Date(course.startsAt.getTime() - 24 * 60 * 60 * 1000);
        if (new Date() > boundary) throw Errors.conflict("开课前 24 小时内不可自行取消");
      } else if (actor.role === "admin") {
        if (!reason) throw Errors.validation("管理员取消必须填写原因");
        await this.audit.write(actor.id, "enrollment_cancel", "enrollments", enrollmentId, {
          reason,
        }, tx);
      } else {
        throw Errors.forbidden();
      }
      if (row.status === "cancelled") return enrollPublic(row);
      if (row.status === "waitlisted") {
        const updated = await tx.enrollment.update({
          where: { id: enrollmentId },
          data: { status: "cancelled" },
        });
        return enrollPublic(updated);
      }
      await tx.enrollment.update({
        where: { id: enrollmentId },
        data: { status: "cancelled" },
      });
      await tx.course.update({
        where: { id: courseId },
        data: { enrolledCount: { decrement: 1 } },
      });
      // 候补转正只挑存活记录，避免把回收站里已软删除的候补"复活"。
      const wait = await tx.enrollment.findFirst({
        where: { courseId, status: "waitlisted", deletedAt: null },
        orderBy: { createdAt: "asc" },
      });
      if (wait) {
        const promoted = await tx.enrollment.update({
          where: { id: wait.id },
          data: { status: "enrolled" },
        });
        await tx.course.update({
          where: { id: courseId },
          data: { enrolledCount: { increment: 1 } },
        });
        await this.notes.insertIgnore(tx, {
          userId: wait.userId,
          event: "waitlist_promoted",
          resourceType: "enrollment",
          resourceId: wait.id,
          dedupeKey: `${wait.userId}:waitlist_promoted:enrollment:${wait.id}`,
          title: "候补已转正",
          body: course.title,
        });
        return enrollPublic(promoted);
      }
      return enrollPublic({ ...row, status: "cancelled" });
    });
  }
}
