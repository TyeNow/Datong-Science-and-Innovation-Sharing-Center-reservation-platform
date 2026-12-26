import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { rejectReasonText } from "../../common/constants/reject-reason";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requestHash } from "../../common/utils/hash";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { resolveRange } from "../../common/utils/period-range";
import { addWorkdays, SLA_WORKDAYS } from "../../common/utils/workdays";
import { pickEnum } from "../../common/utils/validate";
import { HolidaysService } from "../holidays/holidays.service";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsService } from "../labs/labs.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsService } from "../periods/periods.service";
import { insertReservation } from "../reservations/occupancy.util";
import { GrowthPipelineService } from "../v2/growth-pipeline.service";
import { CreateExperimentRequestDto, ReviewExperimentDto } from "./dto/experiment-request.dto";
import { experimentRequestPublic as toPublic } from "./experiment-request.mapper";

@Injectable()
export class ExperimentRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labs: LabsService,
    private readonly periods: PeriodsService,
    private readonly holidays: HolidaysService,
    private readonly idem: IdempotencyService,
    private readonly notes: NotificationsRepository,
    private readonly growth: GrowthPipelineService,
  ) {}

  async list(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.ExperimentRequestWhereInput = { deletedAt: null };
    // 学生仅见自己的申请；教师与实验员可见全部（口径见 SPEC §6）
    if (actor.role === "student") where.userId = actor.id;
    // V2.6.2：此前 status / sla_overdue 两个查询参数被静默忽略，
    // 导致管理员工作台的「待审数」「超期数」实际是全部申请数。
    const status = pickEnum(
      query.status,
      ["pending", "approved", "rejected", "withdrawn", "completed"] as const,
      "状态筛选",
    );
    if (status) where.status = status;
    if (query.sla_overdue === "true") where.slaOverdue = true;
    const [items, total] = await Promise.all([
      this.prisma.experimentRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        // 审核表要显示申请人姓名与目标实验室，只给 UUID 无法阅读。
        include: {
          lab: { select: { name: true, roomCode: true } },
          user: { select: { name: true, className: true, grade: true } },
          reservation: {
            select: { date: true, periodIds: true, startsAt: true, endsAt: true, status: true },
          },
        },
      }),
      this.prisma.experimentRequest.count({ where }),
    ]);
    return pageResult(
      items.map((row) => ({
        ...toPublic(row),
        user_name: row.user?.name ?? null,
        class_or_group: row.user?.className ?? null,
        grade: row.user?.grade ?? null,
        lab: row.lab ? { name: row.lab.name, room_code: row.lab.roomCode } : null,
      })),
      total,
      page,
      limit,
    );
  }

  async get(actor: AuthUser, id: string) {
    const row = await this.prisma.experimentRequest.findFirst({
      where: { id, deletedAt: null },
      include: {
        reservation: {
          select: { date: true, periodIds: true, startsAt: true, endsAt: true, status: true },
        },
        lab: { select: { name: true, roomCode: true } },
        user: { select: { name: true, className: true, grade: true } },
      },
    });
    if (!row) throw Errors.notFound("申请不存在");
    if (actor.role === "student" && row.userId !== actor.id) throw Errors.forbidden();
    return {
      ...toPublic(row),
      user_name: row.user?.name ?? null,
      class_or_group: row.user?.className ?? null,
      grade: row.user?.grade ?? null,
      lab: row.lab ? { name: row.lab.name, room_code: row.lab.roomCode } : null,
    };
  }

  /**
   * 学生自提：目标用户恒为自己，忽略 student_id（若传了别人则拒绝）。
   * 教师/管理员代提交：必须指定 student_id，且该用户须为在册学生。
   */
  private async resolveSubmitTarget(actor: AuthUser, studentId?: string) {
    if (actor.role === "student") {
      if (studentId && studentId !== actor.id) throw Errors.forbidden("学生只能为自己提交申请");
      return { userId: actor.id, submittedBy: null as string | null };
    }
    if (!studentId) throw Errors.validation("教师或管理员代提交时必须指定 student_id");
    const student = await this.prisma.user.findFirst({
      where: { id: studentId, role: "student", status: "active", deletedAt: null },
      select: { id: true },
    });
    if (!student) throw Errors.notFound("该学生不存在或已停用");
    return { userId: student.id, submittedBy: actor.id as string | null };
  }

  /**
   * V2.2 · 申请单器材明细落库。
   *
   * 只接受「该申请所选实验室」下的有效器材关联，防止前端传别的实验室的 ID
   * 造成越权或脏数据；每件写一行，带名称与危险标签快照，器材后续改名/删除
   * 都不会让历史使用率读不懂。
   */
  private async saveEquipmentDetails(
    tx: Prisma.TransactionClient,
    requestId: string,
    dto: CreateExperimentRequestDto & { periodLabel?: string | null; targetUserId: string; sessionDate: string },
  ): Promise<void> {
    const linkIds = (dto.equipment_link_ids ?? []).slice(0, 100);
    if (linkIds.length === 0) return;
    const rows = await tx.$queryRaw<
      Array<{
        link_id: string;
        equipment_id: string;
        name: string;
        hazard_tags: string[];
        quantity: number;
      }>
    >(Prisma.sql`
      SELECT el.id::text AS link_id, e.id::text AS equipment_id, e.name,
             e.hazard_tags, el.quantity
        FROM v2_equipment_lab el
        JOIN v2_equipment e ON e.id = el.equipment_id
       WHERE el.id IN (${Prisma.join(linkIds.map((id) => Prisma.sql`${id}::uuid`))})
         AND el.lab_id = ${dto.lab_id}::uuid
         AND el.deleted_at IS NULL AND e.deleted_at IS NULL
    `);
    if (rows.length === 0) return;
    // B1d：含任何危险标签时必须勾选安全知悉
    const hazardous = rows.some((r) => (r.hazard_tags ?? []).length > 0);
    if (hazardous && dto.safety_ack !== true) {
      throw Errors.validation("所选器材含危险标签，请先勾选「已知悉安全要求」");
    }
    for (const r of rows) {
      const tags = r.hazard_tags ?? [];
      const tagsSql = tags.length
        ? Prisma.sql`ARRAY[${Prisma.join(tags)}]::TEXT[]`
        : Prisma.sql`'{}'::TEXT[]`;
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_request_equipment
          (request_type, request_id, lab_id, equipment_id, equipment_lab_id,
           name_snapshot, hazard_tags_snapshot, quantity, student_id,
           session_date, period_label, created_at)
        VALUES ('experiment_request', ${requestId}::uuid, ${dto.lab_id}::uuid,
                ${r.equipment_id}::uuid, ${r.link_id}::uuid,
                ${r.name}, ${tagsSql},
                ${r.quantity}, ${dto.targetUserId}::uuid,
                ${dto.sessionDate}::date, ${dto.periodLabel ?? null}, now())
      `);
    }
  }

  async create(actor: AuthUser, dto: CreateExperimentRequestDto) {
    const target = await this.resolveSubmitTarget(actor, dto.student_id);
    const endpoint = "POST /experiment-requests";
    const hash = requestHash("POST", "/api/v1/experiment-requests", dto);
    const holidays = await this.holidays.holidayDates();
    const dueAt = addWorkdays(new Date(), SLA_WORKDAYS, holidays);
    return this.prisma.$transaction(async (tx) => {
      const began = await this.idem.begin(tx, actor.id, dto.client_token, endpoint, hash);
      if (began.kind === "replay") return began.body;
      await this.labs.requireBookable(dto.lab_id);
      const periods = await this.periods.loadMany(dto.period_ids);
      const { startsAt, endsAt } = resolveRange(dto.date, dto.period_ids, periods);
      // "同一时段已有在途申请"只针对同一实验室、同一时间区间。
      // 原来只比对时间，导致学生换个实验室提交也被拦，提示还看不出问题在哪。
      const overlap = await tx.experimentRequest.findFirst({
        where: {
          userId: target.userId,
          labId: dto.lab_id,
          status: "pending",
          deletedAt: null,
          reservation: { startsAt, endsAt, status: "pending" },
        },
      });
      if (overlap) throw Errors.conflict("该实验室此时段已有在途申请，请勿重复提交");
      const reqRow = await tx.experimentRequest.create({
        data: {
          userId: target.userId,
          submittedBy: target.submittedBy,
          labId: dto.lab_id,
          title: dto.title,
          description: dto.description,
          dueAt,
        },
      });
      // V2.2：把学生选中的器材写成明细（名称 + 危险标签快照），支撑可溯源使用率。
      // 危险器材必须勾选安全知悉（B1d）；校验放在建单后、同一事务内，失败整体回滚。
      await this.saveEquipmentDetails(tx, reqRow.id, {
        ...dto,
        targetUserId: target.userId,
        sessionDate: dto.date,
        periodLabel: periods.map((p) => p.name).filter(Boolean).join("、") || null,
      });
      try {
        const occ = await insertReservation(tx, {
          labId: dto.lab_id,
          userId: target.userId,
          date: new Date(dto.date),
          periodIds: dto.period_ids,
          startsAt,
          endsAt,
          status: "pending",
          source: "experiment_request",
          sourceId: reqRow.id,
        });
        const updated = await tx.experimentRequest.update({
          where: { id: reqRow.id },
          data: { reservationId: occ.id },
        });
        const admins = await tx.user.findMany({
          where: { role: "admin", status: "active", deletedAt: null },
        });
        for (const admin of admins) {
          await this.notes.insertIgnore(tx, {
            userId: admin.id,
            event: "experiment_pending",
            resourceType: "experiment_request",
            resourceId: updated.id,
            dedupeKey: `${admin.id}:experiment_pending:experiment_request:${updated.id}`,
            title: "待审自主实验",
            body: dto.title,
          });
        }
        const body = toPublic(updated);
        await this.idem.complete(tx, actor.id, dto.client_token, 201, body, {
          type: "experiment_request",
          id: updated.id,
        });
        return body;
      } catch (err) {
        // 与预约一致：排他约束抛出的是 Postgres 错误，要先翻译；
        // 事务已 aborted，不能再写幂等记录（会 25P02），直接抛翻译后的 AppError。
        const mapped = mapPgError(err);
        if (mapped) throw mapped;
        throw err;
      }
    });
  }

  async approve(id: string, actor: AuthUser) {
    const reservationId = await this.prisma.$transaction(async (tx) => {
      const row = await tx.experimentRequest.findFirst({ where: { id, deletedAt: null } });
      if (!row) throw Errors.notFound("申请不存在");
      if (row.status !== "pending") throw Errors.conflict("仅待审申请可批准");
      // 两人同时审核同一条时，只允许一个 CAS 成功；失败方拿到 409，
      // 不会继续写时间线、通知和成长档案。
      const claimed = await tx.experimentRequest.updateMany({
        where: { id, deletedAt: null, status: "pending" },
        data: { status: "approved" },
      });
      if (claimed.count !== 1) throw Errors.conflict("仅待审申请可批准");
      if (row.reservationId) {
        await tx.reservation.update({
          where: { id: row.reservationId },
          data: { status: "approved" },
        });
        // 审核痕迹必须落到预约的时间线上。
        // 以前这里只改了 status，预约详情里的「审核时间线」是空的，
        // 而且漏斗也判定不出"这条预约通过过"（它只认 reservations.approve 写的痕迹）。
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO ops_reservation_meta (reservation_id, reviewed_by, reviewed_at, updated_at)
          VALUES (${row.reservationId}::uuid, ${actor.id}::uuid, now(), now())
          ON CONFLICT (reservation_id) DO UPDATE
            SET reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at, updated_at = now()
        `);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO ops_reservation_events
            (reservation_id, action, actor_id, actor_name, from_status, to_status, note)
          VALUES (${row.reservationId}::uuid, 'approve', ${actor.id}::uuid, ${actor.name}, 'pending', 'approved', '自主实验申请审核通过')
        `);
      }
      await this.notes.insertIgnore(tx, {
        userId: row.userId,
        event: "experiment_approved",
        resourceType: "experiment_request",
        resourceId: row.id,
        dedupeKey: `${row.userId}:experiment_approved:experiment_request:${row.id}`,
        title: "自主实验已通过",
        body: row.title,
      });
      // 管理员侧的「待审自主实验」是待办通知，业务单已出结果就必须闭环，
      // 否则铃铛里会一直挂着「待审」且未读数不降。
      await this.notes.resolvePending(tx, "experiment_request", id);
      return row.reservationId;
    });

    // 事务线 → 成长线：自主实验通过后关联预约也变成 approved，
    // 这里同样要开一份实验档案，否则学生的成长档案永远是空的。
    // 走统一流水线入口，与 reservations.approve() 行为一致。
    if (reservationId) {
      await this.growth.openSessionForApprovedReservation(reservationId, {
        id: actor.id,
        name: actor.name,
      });
    }
    const updated = await this.prisma.experimentRequest.findFirst({ where: { id } });
    return toPublic(updated!);
  }

  async reject(id: string, dto: ReviewExperimentDto) {
    const reasonText = rejectReasonText(dto.reason_code, dto.reason_detail);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.experimentRequest.findFirst({ where: { id, deletedAt: null } });
      if (!row) throw Errors.notFound("申请不存在");
      if (row.status !== "pending") throw Errors.conflict("仅待审申请可驳回");
      const claimed = await tx.experimentRequest.updateMany({
        where: { id, deletedAt: null, status: "pending" },
        data: {
          status: "rejected",
          rejectReasonCode: dto.reason_code,
          rejectReasonDetail: dto.reason_detail ?? null,
        },
      });
      if (claimed.count !== 1) throw Errors.conflict("仅待审申请可驳回");
      const updated = {
        ...row,
        status: "rejected",
        rejectReasonCode: dto.reason_code,
        rejectReasonDetail: dto.reason_detail ?? null,
      };
      if (row.reservationId) {
        await tx.reservation.update({
          where: { id: row.reservationId },
          data: { status: "rejected", rejectReason: reasonText },
        });
      }
      await this.notes.insertIgnore(tx, {
        userId: row.userId,
        event: "experiment_rejected",
        resourceType: "experiment_request",
        resourceId: row.id,
        dedupeKey: `${row.userId}:experiment_rejected:experiment_request:${row.id}`,
        title: "自主实验未通过",
        body: reasonText,
      });
      await this.notes.resolvePending(tx, "experiment_request", id);
      return toPublic(updated);
    });
  }

  async withdraw(actor: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.experimentRequest.findFirst({ where: { id, deletedAt: null } });
      if (!row) throw Errors.notFound("申请不存在");
      if (row.userId !== actor.id) throw Errors.forbidden();
      if (row.status !== "pending") throw Errors.conflict("仅待审申请可撤回");
      const claimed = await tx.experimentRequest.updateMany({
        where: { id, deletedAt: null, status: "pending" },
        data: { status: "withdrawn" },
      });
      if (claimed.count !== 1) throw Errors.conflict("仅待审申请可撤回");
      const updated = { ...row, status: "withdrawn" };
      if (row.reservationId) {
        await tx.reservation.update({
          where: { id: row.reservationId },
          data: { status: "cancelled" },
        });
      }
      await this.notes.resolvePending(tx, "experiment_request", id);
      await this.notes.resolvePending(tx, "reservation", row.reservationId ?? id);
      return toPublic(updated);
    });
  }
}
