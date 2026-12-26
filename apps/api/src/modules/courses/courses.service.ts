import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requestHash } from "../../common/utils/hash";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { resolveRange } from "../../common/utils/period-range";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsService } from "../labs/labs.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsService } from "../periods/periods.service";
import { insertReservation } from "../reservations/occupancy.util";
import { coursePublic } from "./courses.mapper";
import { CreateCourseDto, PublishCourseDto } from "./dto/course.dto";
import { CourseBatchDto } from "./dto/course-batch.dto";

@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labs: LabsService,
    private readonly periods: PeriodsService,
    private readonly idem: IdempotencyService,
    private readonly notes: NotificationsRepository,
  ) {}

  async list(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.CourseWhereInput = { deletedAt: null };
    if (actor.role !== "admin") where.status = { not: "draft" };
    const [items, total] = await Promise.all([
      this.prisma.course.findMany({ where, orderBy: { startsAt: "desc" }, skip, take: limit }),
      this.prisma.course.count({ where }),
    ]);
    return pageResult(items.map(coursePublic), total, page, limit);
  }

  async get(actor: AuthUser, id: string) {
    const row = await this.prisma.course.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("课程不存在");
    if (row.status === "draft" && actor.role !== "admin") throw Errors.forbidden();
    return coursePublic(row);
  }

  async create(dto: CreateCourseDto) {
    const periods = await this.periods.loadMany(dto.period_ids);
    const { startsAt, endsAt } = resolveRange(dto.course_date, dto.period_ids, periods);
    const open = new Date(dto.signup_open_at);
    const close = new Date(dto.signup_close_at);
    if (!(close > open)) throw Errors.validation("报名截止必须晚于开始");
    const row = await this.prisma.course.create({
      data: {
        title: dto.title,
        description: dto.description,
        labId: dto.lab_id,
        courseDate: new Date(dto.course_date),
        periodIds: dto.period_ids,
        startsAt,
        endsAt,
        signupOpenAt: open,
        signupCloseAt: close,
        capacity: dto.capacity,
        status: "draft",
      },
    });
    return coursePublic(row);
  }

  async patch(id: string, dto: CreateCourseDto) {
    if (dto.version === undefined) throw Errors.validation("修改必须携带 version");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.course.findFirst({ where: { id, deletedAt: null } });
      if (!row) throw Errors.notFound("课程不存在");
      if (row.version !== dto.version) {
        throw Errors.conflict("版本冲突", "STALE_VERSION");
      }
      const activeEnroll = await tx.enrollment.count({
        where: { courseId: id, status: { in: ["enrolled", "waitlisted"] } },
      });
      const roomChanging =
        dto.lab_id !== row.labId || dto.course_date !== row.courseDate.toISOString().slice(0, 10);
      if (row.status !== "draft" && activeEnroll > 0 && roomChanging) {
        throw Errors.conflict("已有报名不得改房间或时间", "COURSE_HAS_ENROLLMENTS");
      }
      if (dto.capacity < row.enrolledCount) {
        throw Errors.conflict("容量不得低于已报人数");
      }
      const periods = await this.periods.loadMany(dto.period_ids);
      const { startsAt, endsAt } = resolveRange(dto.course_date, dto.period_ids, periods);
      if (row.status !== "draft" && row.reservationId && roomChanging) {
        await this.labs.requireBookable(dto.lab_id);
        await tx.reservation.update({
          where: { id: row.reservationId },
          data: {
            labId: dto.lab_id,
            date: new Date(dto.course_date),
            periodIds: dto.period_ids,
            startsAt,
            endsAt,
          },
        });
      }
      const updated = await tx.course.update({
        where: { id },
        data: {
          title: dto.title,
          description: dto.description,
          labId: dto.lab_id,
          courseDate: new Date(dto.course_date),
          periodIds: dto.period_ids,
          startsAt,
          endsAt,
          signupOpenAt: new Date(dto.signup_open_at),
          signupCloseAt: new Date(dto.signup_close_at),
          capacity: dto.capacity,
          version: { increment: 1 },
        },
      });
      return coursePublic(updated);
    });
  }

  /** 真删除（软删），从所有列表与首页概览消失。 */
  async remove(id: string) {
    const row = await this.prisma.course.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("课程不存在");
    await this.prisma.course.update({
      where: { id },
      data: { deletedAt: new Date(), status: "draft" },
    });
    return { ok: true };
  }

  async batchDelete(dto: CourseBatchDto) {
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    const result = await this.prisma.course.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: { deletedAt: new Date(), status: "draft" },
    });
    return { total: ids.length, deleted: result.count };
  }

  async publish(actor: AuthUser, id: string, dto: PublishCourseDto) {
    const endpoint = `POST /courses/${id}/publish`;
    const hash = requestHash("POST", `/api/v1/courses/${id}/publish`, dto);
    return this.prisma.$transaction(async (tx) => {
      const began = await this.idem.begin(tx, actor.id, dto.client_token, endpoint, hash);
      if (began.kind === "replay") return began.body;
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status FROM courses WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE
      `;
      const locked = rows[0];
      if (!locked) throw Errors.notFound("课程不存在");
      if (locked.status !== "draft") throw Errors.conflict("仅草稿可发布");
      const course = await tx.course.findUnique({ where: { id } });
      if (!course) throw Errors.notFound("课程不存在");
      await this.labs.requireBookable(course.labId);
      try {
        const occ = await insertReservation(tx, {
          labId: course.labId,
          userId: actor.id,
          date: course.courseDate,
          periodIds: course.periodIds,
          startsAt: course.startsAt,
          endsAt: course.endsAt,
          status: "approved",
          source: "open_course",
          sourceId: course.id,
        });
        const updated = await tx.course.update({
          where: { id },
          data: { status: "published", reservationId: occ.id, version: { increment: 1 } },
        });
        const students = await tx.user.findMany({
          where: { role: "student", status: "active", approvalStatus: "approved", deletedAt: null },
          take: 200,
        });
        for (const s of students) {
          await this.notes.insertIgnore(tx, {
            userId: s.id,
            event: "course_published",
            resourceType: "course",
            resourceId: updated.id,
            dedupeKey: `${s.id}:course_published:course:${updated.id}`,
            title: "开放课已发布",
            body: updated.title,
          });
        }
        const body = coursePublic(updated);
        await this.idem.complete(tx, actor.id, dto.client_token, 200, body, {
          type: "course",
          id: updated.id,
        });
        return body;
      } catch (err) {
        // 时段冲突来自 Postgres 排他约束（P2039/23P01），必须先翻译；
        // 事务已 aborted，不能再写幂等记录，否则二次报错 25P02 覆盖真实原因。
        const mapped = mapPgError(err);
        if (mapped) throw mapped;
        throw err;
      }
    });
  }
}
