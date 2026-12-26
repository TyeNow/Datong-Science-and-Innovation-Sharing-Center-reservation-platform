import { Injectable, Optional } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requestHash } from "../../common/utils/hash";
import { csvDocument } from "../../common/utils/csv";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { resolveRange } from "../../common/utils/period-range";
import { optionalUuid, pickEnum, requireUuid, safeDate } from "../../common/utils/validate";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsService } from "../labs/labs.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsService } from "../periods/periods.service";
import { GrowthPipelineService } from "../v2/growth-pipeline.service";
import { MailNotifier } from "../mail/mail-notifier";
import { AuditService } from "../audit-logs/audit.service";
import { ReservationWaitlistService } from "./reservation-waitlist.service";
import {
  AdminCancelDto,
  BatchReviewDto,
  CreateReservationDto,
  ReservationReviewDto,
  UpdateRemarkDto,
} from "./dto/reservation.dto";
import { insertReservation, occupancyResponse } from "./occupancy.util";

type Q = Record<string, string | undefined>;
type MetaRow = {
  reservation_id: string;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  reject_reason_code: string | null;
  reject_reason_detail: string | null;
  cancel_reason: string | null;
  cancel_by: string | null;
  cancelled_at: Date | null;
  completed_at: Date | null;
  completed_by: string | null;
  created_by: string | null;
  on_behalf_of_user_id: string | null;
  admin_note: string | null;
  reviewed_by_name: string | null;
  created_by_name: string | null;
  on_behalf_name: string | null;
};

/** 三种历史写法统一收敛到六档 code，再映射成前端 StatusBadge 认识的大写枚举。 */
const REASON_CODE: Record<string, string> = {
  time_conflict: "time_conflict",
  TIME_CONFLICT: "time_conflict",
  时段冲突: "time_conflict",
  safety: "safety",
  SAFETY_REJECT: "safety",
  安全风险: "safety",
  materials: "materials",
  材料试剂不足: "materials",
  equipment: "equipment",
  仪器设备不可用: "equipment",
  procedure: "procedure",
  实验方案不完整: "procedure",
  RESOURCE_UNAVAILABLE: "other",
  other: "other",
  OTHER: "other",
  其他: "other",
};
const REASON_TO_API: Record<string, string> = {
  time_conflict: "TIME_CONFLICT",
  safety: "SAFETY_REJECT",
  materials: "RESOURCE_UNAVAILABLE",
  equipment: "RESOURCE_UNAVAILABLE",
  procedure: "RESOURCE_UNAVAILABLE",
  other: "OTHER",
};
const REASON_TEXT: Record<string, string> = {
  time_conflict: "时段冲突",
  safety: "安全风险",
  materials: "材料试剂不足",
  equipment: "仪器设备不可用",
  procedure: "实验方案不完整",
  other: "其他",
};

/**
 * 驳回原因筛选必须兼容三种历史落库写法：
 * 旧版大写枚举（TIME_CONFLICT / RESOURCE_UNAVAILABLE…）、更早期的中文标签（时段冲突…）、
 * 以及新版六档 code。线上确实同时存在这三种值，只查 code 会把历史驳回记录筛没。
 * RESOURCE_UNAVAILABLE 是旧版四档里"资源类"合并值，无法再细分，因此被每个资源类 code 共享。
 */
const REASON_ALIASES: Record<string, string[]> = {
  time_conflict: ["time_conflict", "TIME_CONFLICT", "时段冲突"],
  safety: ["safety", "SAFETY_REJECT", "安全风险"],
  materials: ["materials", "RESOURCE_UNAVAILABLE", "材料试剂不足"],
  equipment: ["equipment", "RESOURCE_UNAVAILABLE", "仪器设备不可用"],
  procedure: ["procedure", "RESOURCE_UNAVAILABLE", "实验方案不完整"],
  other: ["other", "OTHER", "RESOURCE_UNAVAILABLE", "其他"],
};

function normalizeReason(raw?: string): string {
  if (!raw) return "other";
  return REASON_CODE[raw] ?? "other";
}

const STATUSES = ["pending", "approved", "rejected", "cancelled", "expired", "completed"] as const;

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labs: LabsService,
    private readonly periods: PeriodsService,
    private readonly idem: IdempotencyService,
    private readonly notes: NotificationsRepository,
    private readonly audit: AuditService,
    private readonly growth: GrowthPipelineService,
    private readonly mailer: MailNotifier,
    @Optional() private readonly waitlist?: ReservationWaitlistService,
  ) {}

  /** 占用态 → 非占用态时释放了时段，触发该实验室该日期的候补 FIFO 转正（旁路，失败不影响主流程）。 */
  private maybePromoteWaitlist(
    fromStatus: string,
    toStatus: string,
    labId: string,
    date: Date,
  ): void {
    if (!this.waitlist) return;
    const OCCUPYING = new Set(["pending", "approved"]);
    if (!OCCUPYING.has(fromStatus) || OCCUPYING.has(toStatus)) return;
    void this.waitlist.promoteAvailable(labId, date).catch(() => undefined);
  }

  // ---------------------------------------------------------------- 列表 / 筛选

  /** 惰性生命周期刷新：已结束且未确认完成的 approved 自动转 expired，不依赖额外 cron。 */
  private async refreshLifecycle(): Promise<void> {
    try {
      await this.prisma.$queryRaw`SELECT ops_refresh_reservation_lifecycle()`;
    } catch {
      // 迁移尚未执行时静默降级，不影响列表本身
    }
  }

  private roleCondition(actor: AuthUser): Prisma.Sql {
    if (actor.role === "student") {
      return Prisma.sql`AND (r.user_id = ${actor.id}::uuid OR r.source = 'open_course')`;
    }
    if (actor.role === "teacher") return Prisma.sql`AND r.user_id = ${actor.id}::uuid`;
    return Prisma.empty;
  }

  /** 关键词跨申请人 / 班级教研组 / 年级 / 实验室 / 门牌 / 日期 / 节次 / 事由 / 内部备注。 */
  private async searchIds(actor: AuthUser, keyword: string): Promise<string[]> {
    const kw = keyword.trim().slice(0, 60);
    if (!kw) return [];
    const esc = kw.replace(/[\\%_]/g, (m) => `\\${m}`);
    const like = `%${esc}%`;
    const role = this.roleCondition(actor);
    const sql = Prisma.sql`
      SELECT r.id::text AS id
        FROM reservations r
        LEFT JOIN users u ON u.id = r.user_id
        LEFT JOIN labs l ON l.id = r.lab_id
        LEFT JOIN ops_reservation_meta m ON m.reservation_id = r.id
       WHERE r.deleted_at IS NULL
         ${role}
         AND (
              u.name ILIKE ${like} OR u.class_name ILIKE ${like} OR u.grade ILIKE ${like}
           OR l.name ILIKE ${like} OR l.room_code ILIKE ${like}
           OR r.remark ILIKE ${like} OR CAST(r.date AS TEXT) LIKE ${like}
           OR m.admin_note ILIKE ${like} OR m.reject_reason_detail ILIKE ${like}
           OR m.cancel_reason ILIKE ${like} OR m.on_behalf_of_user_id::text = ANY(
                SELECT id::text FROM users WHERE name ILIKE ${like}
              )
           OR EXISTS (SELECT 1 FROM periods p WHERE p.id = ANY(r.period_ids) AND p.name ILIKE ${like})
         )
       LIMIT 1000
    `;
    // 迁移尚未落库 / 驱动不支持原始查询时降级为「已匹配到 0 条」，不能让整个审核列表 500
    const rows = await this.safeRaw<{ id: string }>(() => this.prisma.$queryRaw<{ id: string }[]>(sql));
    return rows.map((r) => r.id);
  }

  private buildWhere(actor: AuthUser, query: Q, ids?: string[]): Prisma.ReservationWhereInput {
    const where: Prisma.ReservationWhereInput = { deletedAt: null };
    if (actor.role === "student") {
      where.OR = [{ userId: actor.id }, { source: "open_course" }];
    } else if (actor.role === "teacher") {
      where.userId = actor.id;
    }

    // 核心修复：以前这里完全没有读 query.status，七个 TAB 返回同一批数据。
    const status = (query.status ?? "all").trim();
    if (status && status !== "all") {
      if (STATUSES.includes(status as (typeof STATUSES)[number])) {
        where.status = status as never;
      } else {
        throw Errors.validation(`未知的状态筛选：${status}`);
      }
    }
    if (query.reason_code) {
      // 原因细分只在「已驳回 / 全部」下生效，避免把其它状态 TAB 悄悄改成 rejected。
      if (!where.status || where.status === "rejected") {
        const code = normalizeReason(query.reason_code);
        where.status = "rejected";
        where.rejectReason = { in: REASON_ALIASES[code] ?? [code] };
      }
    }
    // 以前这几个参数直接透传：source 传任意值会被 Postgres enum 拒成 500，
    // lab_id / user_id 传乱码会触发 22P02。统一在入口收敛成 400。
    const source = pickEnum(
      query.source,
      ["teacher", "experiment_request", "open_course", "legacy_migration"] as const,
      "预约来源",
    );
    if (source) where.source = source as never;
    const labId = optionalUuid(query.lab_id, "实验室");
    if (labId) where.labId = labId;
    const userId = optionalUuid(query.user_id, "申请人");
    if (userId) {
      // V2.7.13 · user_id 是管理员筛选申请人的参数。此前这里无条件覆盖
      // role 分支写入的 where.userId，教师 / 学生传任意他人 UUID 即可越权
      // 读取他人预约（列表与 CSV 导出都走这套 where）。
      // 非管理员：传他人 id 一律 403；传自己的 id 直接忽略——角色范围已经
      // 锁定本人（学生还带 open_course 的 OR），再覆盖反而会破坏这套范围。
      if (actor.role !== "admin") {
        if (userId !== actor.id) throw Errors.forbidden("只能查看自己名下的预约");
      } else {
        where.userId = userId;
      }
    }
    const from = safeDate(query.date_from);
    const to = safeDate(query.date_to);
    if (from || to) {
      const d: Prisma.DateTimeFilter = {};
      if (from) d.gte = new Date(`${from}T00:00:00Z`);
      if (to) d.lte = new Date(`${to}T23:59:59.999Z`);
      // 起止写反时给出明确提示，而不是静默返回空列表让人以为没数据。
      if (from && to && from > to) throw Errors.validation("开始日期不能晚于结束日期");
      where.date = d;
    }
    if (ids) where.id = { in: ids };
    return where;
  }

  /**
   * TAB 计数跟随当前除状态以外的所有筛选条件（关键词 / 实验室 / 日期 / 来源 / 角色范围）。
   * 以前是全局计数：管理员搜完「张三」后，七个 TAB 上的数字仍是全校总量，容易误判。
   */
  /**
   * 增强字段（ops_* 扩展表）统一走原始 SQL。驱动不支持 $queryRaw、扩展表尚未迁移、
   * 或查询本身报错时一律降级为空结果，绝不让主列表 / 详情 / 搜索因此 500。
   * 用 thunk 包一层，连「$queryRaw 不是函数」这类同步 TypeError 也能兜住
   * ——直接 .catch() 只能兜住 Promise reject。
   */
  private async safeRaw<T>(query: () => PromiseLike<T[]>): Promise<T[]> {
    try {
      return await query();
    } catch {
      return [];
    }
  }

  private async statusCounts(baseWhere: Prisma.ReservationWhereInput): Promise<Record<string, number>> {
    const counts: Record<string, number> = {
      all: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
      cancelled: 0,
      expired: 0,
      completed: 0,
    };
    // TAB 计数是辅助信息，不能因为 groupBy 失败把整个审核列表拖成 500。
    // 单测里的轻量 Prisma mock、以及尚未升级到支持 groupBy 的驱动都会走到降级分支。
    try {
      const rows = await this.prisma.reservation.groupBy({
        by: ["status"],
        where: baseWhere,
        _count: { _all: true },
      });
      for (const r of rows) {
        const n = r._count._all;
        counts[String(r.status)] = n;
        counts.all += n;
      }
    } catch {
      // 降级：逐状态 count。仍失败就保留全 0，列表数据照常返回。
      await Promise.all(
        STATUSES.map(async (s) => {
          try {
            counts[s] = await this.prisma.reservation.count({
              where: { ...baseWhere, status: s as never },
            });
            counts.all += counts[s];
          } catch {
            /* 保留 0 */
          }
        }),
      ).catch(() => undefined);
    }
    return counts;
  }

  private async metasFor(ids: string[]): Promise<Map<string, MetaRow>> {
    if (ids.length === 0) return new Map();
    const rows = await this.safeRaw<MetaRow>(() => this.prisma.$queryRaw<MetaRow[]>(Prisma.sql`
      SELECT m.*, u1.name AS reviewed_by_name, u2.name AS created_by_name,
             u3.name AS on_behalf_name
        FROM ops_reservation_meta m
        LEFT JOIN users u1 ON u1.id = m.reviewed_by
        LEFT JOIN users u2 ON u2.id = m.created_by
        LEFT JOIN users u3 ON u3.id = m.on_behalf_of_user_id
       WHERE m.reservation_id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    `));
    return new Map(rows.map((r) => [r.reservation_id, r]));
  }

  async list(actor: AuthUser, query: Q) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    await this.refreshLifecycle();
    const ids = query.keyword?.trim() ? await this.searchIds(actor, query.keyword) : undefined;
    const where = this.buildWhere(actor, query, ids);
    // 计数用「去掉状态与驳回原因」的同一套筛选，保证 TAB 数字与当前列表口径一致。
    const baseWhere = this.buildWhere(
      actor,
      { ...query, status: "all", reason_code: undefined },
      ids,
    );
    const orderBy: Prisma.ReservationOrderByWithRelationInput =
      query.sort === "created_asc"
        ? { createdAt: "asc" }
        : query.sort === "date_asc"
          ? { startsAt: "asc" }
          : query.sort === "date_desc"
            ? { startsAt: "desc" }
            : { startsAt: "desc" };

    const [items, total, counts] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: {
          lab: { select: { name: true, roomCode: true } },
          user: { select: { name: true, className: true, grade: true, role: true, principal: true } },
        },
      }),
      this.prisma.reservation.count({ where }),
      this.statusCounts(baseWhere),
    ]);
    const periodNames = await this.periodNames(items.flatMap((r) => r.periodIds));
    const metas = await this.metasFor(items.map((r) => r.id));
    return {
      ...pageResult(
        items.map((row) => {
          const meta = metas.get(row.id);
          const reasonCode = meta?.reject_reason_code ?? (row.rejectReason ? normalizeReason(row.rejectReason) : null);
          return {
            ...occupancyResponse(row),
            user_name: row.user?.name ?? null,
            user_role: row.user?.role ?? null,
            user_principal: row.user?.principal ?? null,
            class_or_group: row.user?.className ?? null,
            grade: row.user?.grade ?? null,
            lab: row.lab ? { name: row.lab.name, room_code: row.lab.roomCode } : null,
            period_names: row.periodIds.map((id) => periodNames.get(id)).filter(Boolean),
            created_at: row.createdAt,
            updated_at: row.updatedAt,
            // 修复：以前 reason_type 从未返回，驳回原因细分永远显示成笼统「已驳回」
            reason_type: reasonCode ? REASON_TO_API[reasonCode] ?? "OTHER" : null,
            reason_code: reasonCode,
            reason_label: reasonCode ? REASON_TEXT[reasonCode] : null,
            reject_reason_detail: meta?.reject_reason_detail ?? null,
            reviewed_by_name: meta?.reviewed_by_name ?? null,
            reviewed_at: meta?.reviewed_at ?? null,
            cancel_reason: meta?.cancel_reason ?? null,
            completed_at: meta?.completed_at ?? null,
            admin_note: meta?.admin_note ?? null,
            created_by_name: meta?.created_by_name ?? null,
            on_behalf_name: meta?.on_behalf_name ?? null,
          };
        }),
        total,
        page,
        limit,
      ),
      counts,
    };
  }

  private async periodNames(ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map<string, string>();
    const rows = await this.prisma.period.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((p) => [p.id, p.name]));
  }

  /** 审核详情：基础信息 + 扩展元数据 + 完整操作时间线 + 当前可用动作。 */
  async detail(actor: AuthUser, id: string) {
    requireUuid(id, "预约");
    const row = await this.prisma.reservation.findFirst({
      where: { id, deletedAt: null },
      include: {
        lab: { select: { name: true, roomCode: true } },
        user: { select: { name: true, className: true, grade: true, role: true, principal: true } },
      },
    });
    if (!row) throw Errors.notFound("预约不存在");
    if (actor.role !== "admin" && row.userId !== actor.id && row.source !== "open_course") {
      throw Errors.forbidden();
    }
    const metas = await this.metasFor([id]);
    const meta = metas.get(id) ?? null;
    type EventRow = {
      id: string;
      action: string;
      actor_name: string | null;
      from_status: string | null;
      to_status: string | null;
      note: string | null;
      created_at: Date;
    };
    const events = await this.safeRaw<EventRow>(() => this.prisma.$queryRaw<EventRow[]>(Prisma.sql`
      SELECT id::text, action, actor_name, from_status, to_status, note, created_at
        FROM ops_reservation_events
       WHERE reservation_id = ${id}::uuid
       ORDER BY created_at ASC
    `));
    const periodNames = await this.periodNames(row.periodIds);
    return {
      ...occupancyResponse(row),
      user_name: row.user?.name ?? null,
      class_or_group: row.user?.className ?? null,
      grade: row.user?.grade ?? null,
      user_role: row.user?.role ?? null,
      lab: row.lab ? { name: row.lab.name, room_code: row.lab.roomCode } : null,
      period_names: row.periodIds.map((p) => periodNames.get(p)).filter(Boolean),
      created_at: row.createdAt,
      reason_type: row.rejectReason ? REASON_TO_API[normalizeReason(row.rejectReason)] : null,
      reason_label: row.rejectReason ? REASON_TEXT[normalizeReason(row.rejectReason)] : null,
      meta,
      events,
      actions: this.availableActions(actor.role, row.status),
    };
  }

  private availableActions(role: string, status: string): string[] {
    if (role !== "admin") {
      return role === "teacher" && status === "pending" ? ["cancel"] : [];
    }
    if (status === "pending") return ["approve", "reject", "cancel", "remark"];
    if (status === "approved") return ["cancel", "complete", "remark"];
    if (status === "rejected" || status === "expired" || status === "cancelled") {
      return ["reopen", "remark"];
    }
    return ["remark"];
  }

  async get(actor: AuthUser, id: string) {
    requireUuid(id, "预约");
    const row = await this.prisma.reservation.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("预约不存在");
    if (actor.role !== "admin" && row.userId !== actor.id && row.source !== "open_course") {
      throw Errors.forbidden();
    }
    return occupancyResponse(row);
  }

  // ---------------------------------------------------------------- 事件与元数据

  private eventSql(
    db: Prisma.TransactionClient | PrismaService,
    resId: string,
    action: string,
    actor: AuthUser,
    from: string | null,
    to: string | null,
    note?: string | null,
  ) {
    return db.$executeRaw(Prisma.sql`
      INSERT INTO ops_reservation_events
        (reservation_id, action, actor_id, actor_name, from_status, to_status, note)
      VALUES (${resId}::uuid, ${action}, ${actor.id}::uuid, ${actor.name}, ${from}, ${to}, ${note ?? null})
    `);
  }

  private metaUpsert(
    db: Prisma.TransactionClient | PrismaService,
    resId: string,
    patch: Prisma.Sql,
  ) {
    return db.$executeRaw(Prisma.sql`
      INSERT INTO ops_reservation_meta (reservation_id) VALUES (${resId}::uuid)
      ON CONFLICT (reservation_id) DO NOTHING
    `).then(() => db.$executeRaw(Prisma.sql`
      UPDATE ops_reservation_meta SET ${patch}, updated_at = now()
       WHERE reservation_id = ${resId}::uuid
    `));
  }

  // ---------------------------------------------------------------- 新建（管理员直接生效）

  async create(actor: AuthUser, dto: CreateReservationDto) {
    if (actor.role === "student") throw Errors.forbidden();
    if (dto.on_behalf_of_user_id && actor.role !== "admin") throw Errors.forbidden();
    const endpoint = "POST /reservations";
    const hash = requestHash("POST", "/api/v1/reservations", dto);
    // 事务提交后才触发成长开卡：流水线要按 reservation_id 反查预约，
    // 事务没提交时那一行还不存在，事务内调用只会查不到然后静默跳过。
    const created = await this.prisma.$transaction(async (tx) => {
      const began = await this.idem.begin(tx, actor.id, dto.client_token, endpoint, hash);
      if (began.kind === "replay") return { body: began.body, reservationId: null as string | null };

      let ownerId = actor.id;
      let ownerName = "";
      if (dto.on_behalf_of_user_id) {
        const target = await tx.user.findFirst({
          where: {
            id: dto.on_behalf_of_user_id,
            deletedAt: null,
            status: "active",
            approvalStatus: "approved",
          },
          select: { id: true, name: true },
        });
        if (!target) throw Errors.validation("代预约对象不存在或账号不可用");
        ownerId = target.id;
        ownerName = target.name;
      }

      await this.labs.requireBookable(dto.lab_id);
      const periods = await this.periods.loadMany(dto.period_ids);
      const { startsAt, endsAt } = resolveRange(dto.date, dto.period_ids, periods);
      // 管理员本身就是最终审核人，自建/代建直接生效；教师仍走待审。
      const status = actor.role === "admin" ? "approved" : "pending";
      try {
        const row = await insertReservation(tx, {
          labId: dto.lab_id,
          userId: ownerId,
          date: new Date(dto.date),
          periodIds: dto.period_ids,
          startsAt,
          endsAt,
          status,
          source: "teacher",
          // 修复：不再改写用户填写的事由；代约信息放进扩展表与时间线。
          remark: dto.remark ?? null,
        });

        await this.metaUpsert(
          tx,
          row.id,
          Prisma.sql`created_by = ${actor.id}::uuid,
                     on_behalf_of_user_id = ${dto.on_behalf_of_user_id ? Prisma.sql`${dto.on_behalf_of_user_id}::uuid` : Prisma.sql`NULL`},
                     admin_note = ${dto.admin_note ?? null},
                     reviewed_by = ${status === "approved" ? Prisma.sql`${actor.id}::uuid` : Prisma.sql`NULL`},
                     reviewed_at = ${status === "approved" ? Prisma.sql`now()` : Prisma.sql`NULL`}`,
        );
        await this.eventSql(
          tx,
          row.id,
          status === "approved" ? "create_approved" : "create_pending",
          actor,
          null,
          status,
          ownerName ? `管理员代 ${ownerName} 创建` : (dto.admin_note ?? null),
        );

        if (status === "pending") {
          const admins = await tx.user.findMany({
            where: { role: "admin", status: "active", deletedAt: null },
          });
          for (const admin of admins) {
            await this.notes.insertIgnore(tx, {
              userId: admin.id,
              event: "reservation_pending",
              resourceType: "reservation",
              resourceId: row.id,
              dedupeKey: `${admin.id}:reservation_pending:reservation:${row.id}`,
              title: "待审预约",
              body: "有新的实验室预约待审核",
            });
          }
          // 邮件通道：老师不打开网站也要知道有待审预约。事务提交后再发（旁路，失败不影响预约）。
          const labName = await tx.lab
            .findUnique({ where: { id: dto.lab_id }, select: { name: true } })
            .then((l) => l?.name ?? "")
            .catch(() => "");
          const applicantName = ownerName || actor.name;
          const detail = `${dto.date} ${labName} · ${dto.period_ids.length} 节次${dto.remark ? ` · ${dto.remark}` : ""}`;
          void this.mailer.notifyAdminsPending({
            kind: "预约",
            applicant: applicantName,
            detail,
            resourceType: "reservation",
            resourceId: row.id,
          });
        } else if (ownerName) {
          await this.notes.insertIgnore(tx, {
            userId: ownerId,
            event: "reservation_approved",
            resourceType: "reservation",
            resourceId: row.id,
            dedupeKey: `${ownerId}:reservation_approved:reservation:${row.id}`,
            title: "实验室预约已生效",
            body: "管理员已为你代约实验室",
          });
        }
        const body = occupancyResponse(row);
        await this.idem.complete(tx, actor.id, dto.client_token, 201, body, {
          type: "reservation",
          id: row.id,
        });
        // 管理员自己建预约时直接生效（status=approved），不会经过 approve()，
        // 所以这里必须显式触发一次「开卡」，否则代学生约的实验室永远长不出实验档案。
        return {
          body,
          reservationId: status === "approved" ? row.id : null,
        };
      } catch (err) {
        const mapped = mapPgError(err);
        if (mapped?.code === 40909) throw mapped;
        throw mapped || err;
      }
    });

    // 事务已提交，预约行现在能被查到了，这时才开卡。
    if (created.reservationId) {
      void this.growth.openSessionForApprovedReservation(created.reservationId, {
        id: actor.id,
        name: actor.name,
      });
    }
    return created.body;
  }

  // ---------------------------------------------------------------- 审核动作

  private async loadForAction(id: string) {
    requireUuid(id, "预约");
    const row = await this.prisma.reservation.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw Errors.notFound("预约不存在");
    return row;
  }

  /**
   * 所有审核动作统一走这里：
   * 1. 条件 updateMany 保证并发下只有一个人能改变状态（避免重复审核 / 重复时间线）；
   * 2. 状态变更、扩展元数据、时间线在同一个事务里，杜绝「状态改了但没留痕」；
   * 3. 通知在事务外尽力而为，通知失败不回滚业务，也不因事务内唯一冲突把事务打进 25P02。
   */
  private async transition(
    actor: AuthUser,
    id: string,
    opts: {
      allowed: string[];
      next: string;
      conflictMessage: string;
      data?: Prisma.ReservationUpdateManyMutationInput;
      meta?: Prisma.Sql | null;
      event: string;
      note?: string | null;
    },
  ) {
    const row = await this.loadForAction(id);
    if (!opts.allowed.includes(row.status)) throw Errors.conflict(opts.conflictMessage);
    let updated: Awaited<ReturnType<typeof this.loadForAction>>;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const claim = await tx.reservation.updateMany({
          where: { id, deletedAt: null, status: { in: opts.allowed as never[] } },
          data: { ...(opts.data ?? {}), status: opts.next as never },
        });
        if (claim.count !== 1) throw Errors.conflict("记录状态已被他人变更，请刷新后重试");
        const fresh = await tx.reservation.findFirstOrThrow({ where: { id } });
        if (opts.meta) await this.metaUpsert(tx, id, opts.meta);
        await this.eventSql(tx, id, opts.event, actor, row.status, opts.next, opts.note);
        // 待办型通知闭环：从 pending 转出（批准 / 驳回 / 取消）后，管理员铃铛里的
        // 「待审预约」必须同事务消失，否则审核完仍显示待审、未读数也不降。
        // 批量审核复用 approve/reject/cancel，因此一处即可全覆盖。
        if (row.status === "pending" && opts.next !== "pending") {
          await this.notes.resolvePending(tx, "reservation", id);
        }
        return fresh;
      });
    } catch (err) {
      const mapped = mapPgError(err);
      if (mapped?.code === 40909) throw Errors.occupancy("该时段已被其他预约占用，无法完成操作");
      throw mapped || err;
    }
    this.maybePromoteWaitlist(row.status, opts.next, row.labId, row.date);
    return { row, updated, body: occupancyResponse(updated) };
  }

  /** 通知与审计属于旁路，失败只记日志，绝不阻断已完成的业务写入。 */
  private notifyBestEffort(data: Parameters<NotificationsRepository["insertIgnore"]>[1]) {
    void this.notes.insertIgnore(this.prisma, data).catch(() => undefined);
  }

  async approve(actor: AuthUser, id: string) {
    const { row, body } = await this.transition(actor, id, {
      allowed: ["pending"],
      next: "approved",
      conflictMessage: "仅待审预约可批准",
      meta: Prisma.sql`reviewed_by = ${actor.id}::uuid, reviewed_at = now(), review_note = ${null}`,
      event: "approve",
    });
    this.notifyBestEffort({
      userId: row.userId,
      event: "reservation_approved",
      resourceType: "reservation",
      resourceId: row.id,
      dedupeKey: `${row.userId}:reservation_approved:reservation:${row.id}`,
      title: "预约已通过",
      body: "实验室预约已通过",
    });
    // 邮件通道：审核结果必须送出去，学生才会知道自己约到了。
    void this.mailer.notifyReviewResult({
      kind: "预约",
      applicant: "",
      applicantId: row.userId,
      approved: true,
      detail: await this.reservationBriefing(row.id),
    });
    // 事务线 → 成长线：批准即自动开出一份实验档案，学生打开成长工作台就有内容可写。
    void this.openGrowthSession(actor, row);
    return body;
  }
  /**
   * 拼一句人话版预约摘要，用于邮件正文。
   * 查不到就退化成最简信息，绝不因为查不到而让通知失败。
   */
  private async reservationBriefing(id: string): Promise<string> {
    try {
      const r = await this.prisma.reservation.findFirst({
        where: { id, deletedAt: null },
        include: { lab: { select: { name: true } } },
      });
      if (!r) return "实验室预约";
      const day = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date);
      // period_ids 是字符串数组，这里只报节次数量（节次名要走另一次查询，不值当）
      const count = Array.isArray(r.periodIds) ? r.periodIds.length : 0;
      return [day, r.lab?.name ?? "", count ? `${count} 节次` : ""].filter(Boolean).join(" · ");
    } catch {
      return "实验室预约";
    }
  }

  /**
   * 预约通过后把这条预约转成学生的实验档案（成长数据流水线的入口）。
   * 全程旁路：任何失败都只记日志，绝不影响预约审核结果。
   */
  private async openGrowthSession(actor: AuthUser, row: {
    id: string; userId: string; labId: string; date: Date;
  }): Promise<void> {
    // 逻辑已下沉到 GrowthPipelineService（统一入口），这里只做转发。
    await this.growth.openSessionForApprovedReservation(row.id, {
      id: actor.id,
      name: actor.name,
    });
  }

  async reject(actor: AuthUser, id: string, dto: ReservationReviewDto) {
    const raw = dto.reason_code ?? dto.reason;
    const code = normalizeReason(raw);
    const detail = dto.reason_detail ?? dto.comment ?? null;
    const { row, body } = await this.transition(actor, id, {
      allowed: ["pending"],
      next: "rejected",
      conflictMessage: "仅待审预约可驳回",
      data: { rejectReason: code },
      meta: Prisma.sql`reviewed_by = ${actor.id}::uuid, reviewed_at = now(),
                       reject_reason_code = ${code}, reject_reason_detail = ${detail}`,
      event: "reject",
      note: `${REASON_TEXT[code]}${detail ? ` · ${detail}` : ""}`,
    });
    this.notifyBestEffort({
      userId: row.userId,
      event: "reservation_rejected",
      resourceType: "reservation",
      resourceId: row.id,
      dedupeKey: `${row.userId}:reservation_rejected:reservation:${row.id}`,
      title: "预约未通过",
      body: `${REASON_TEXT[code]}${detail ? `：${detail}` : ""}`,
    });
    // 邮件通道：驳回也要说清楚原因，学生才知道怎么改。
    void this.mailer.notifyReviewResult({
      kind: "预约",
      applicant: "",
      applicantId: row.userId,
      approved: false,
      detail: `${REASON_TEXT[code]}${detail ? ` · ${detail}` : ""}`,
    });
    return body;
  }

  /** 管理员取消任意在途预约；教师仅可取消自己的待审预约。 */
  async cancel(actor: AuthUser, id: string, dto: AdminCancelDto) {
    const row = await this.loadForAction(id);
    if (row.status === "expired" || row.status === "completed") {
      throw Errors.conflict("已结束的占用不能取消");
    }
    if (row.status === "cancelled") throw Errors.conflict("预约已是取消状态");
    if (actor.role === "student") throw Errors.forbidden();
    if (actor.role === "teacher") {
      if (row.userId !== actor.id || row.source !== "teacher" || row.status !== "pending") {
        throw Errors.forbidden();
      }
    }
    const reason = dto.reason?.trim();
    if (!reason) throw Errors.validation("请填写取消原因");
    const { body } = await this.transition(actor, id, {
      allowed: ["pending", "approved", "rejected"],
      next: "cancelled",
      conflictMessage: "该状态不能取消",
      meta: Prisma.sql`cancel_reason = ${reason}, cancel_by = ${actor.id}::uuid, cancelled_at = now()`,
      event: "cancel",
      note: reason,
    });
    void this.audit.write(actor.id, "reservation_cancel", "reservations", id, { reason }).catch(() => undefined);
    return body;
  }

  async complete(actor: AuthUser, id: string) {
    if (actor.role !== "admin") throw Errors.forbidden();
    const { body } = await this.transition(actor, id, {
      allowed: ["approved", "expired"],
      next: "completed",
      conflictMessage: "仅已通过或已过期的预约可标记完成",
      meta: Prisma.sql`completed_at = now(), completed_by = ${actor.id}::uuid`,
      event: "complete",
      note: "管理员确认实验已完成",
    });
    return body;
  }

  /** 误操作补救：把已驳回 / 已取消 / 已过期恢复成待审，占用冲突由排他约束兜底。 */
  async reopen(actor: AuthUser, id: string) {
    if (actor.role !== "admin") throw Errors.forbidden();
    const { body } = await this.transition(actor, id, {
      allowed: ["rejected", "cancelled", "expired"],
      next: "pending",
      conflictMessage: "该状态无需恢复待审",
      data: { rejectReason: null },
      // V2.7.13 · 列表优先读 meta.reject_reason_code，只清主表 rejectReason 会让
      // 恢复后的 pending 仍显示旧驳回理由。这里把驳回痕迹一并清空。
      meta: Prisma.sql`reject_reason_code = ${null}, reject_reason_detail = ${null},
                       reviewed_by = ${null}, reviewed_at = ${null}, review_note = ${null}`,
      event: "reopen",
      note: "管理员恢复为待审",
    });
    return body;
  }

  async updateRemark(actor: AuthUser, id: string, dto: UpdateRemarkDto) {
    if (actor.role === "student") throw Errors.forbidden();
    const row = await this.loadForAction(id);
    if (actor.role === "teacher" && row.userId !== actor.id) throw Errors.forbidden();
    // admin_note 是管理员内部备注（不向归属账号展示，只进审核时间线）。
    // 教师即使对每个细节改了 remark，也不该能写这个字段 —— 旧代码只校验
    // 「是不是自己的预约」，然后无条件把 dto.admin_note 写进去，等于给
    // 教师开了一个往管理员专用字段塞内容的口子。这里按角色收敛。
    const adminNote = actor.role === "admin" ? dto.admin_note : undefined;
    const { body } = await this.transition(actor, id, {
      allowed: [row.status],
      next: row.status,
      conflictMessage: "该状态不能修改备注",
      data: dto.remark !== undefined ? { remark: dto.remark } : {},
      meta: adminNote !== undefined ? Prisma.sql`admin_note = ${adminNote}` : null,
      event: "remark",
      note: adminNote !== undefined ? "更新事由 / 内部备注" : "更新事由",
    });
    return body;
  }

  async batchReview(actor: AuthUser, dto: BatchReviewDto) {
    if (actor.role !== "admin") throw Errors.forbidden();
    const succeeded: string[] = [];
    const failed: { id: string; message: string }[] = [];
    for (const id of dto.ids) {
      try {
        if (dto.action === "approve") await this.approve(actor, id);
        else if (dto.action === "reject") {
          await this.reject(actor, id, {
            reason: dto.reason,
            reason_detail: dto.reason_detail,
          });
        } else if (dto.action === "cancel") {
          await this.cancel(actor, id, { reason: dto.cancel_reason || "管理员批量取消" });
        } else if (dto.action === "complete") await this.complete(actor, id);
        else if (dto.action === "delete") await this.purge(actor, id);
        succeeded.push(id);
      } catch (err) {
        failed.push({
          id,
          message: err instanceof Error ? err.message : "操作失败",
        });
      }
    }
    return { succeeded, failed, total: dto.ids.length };
  }

  /** CSV 导出：沿用列表的筛选口径，最多 1000 条，UTF-8 BOM 保证 Excel 不乱码。 */
  async exportCsv(actor: AuthUser, query: Q): Promise<string> {
    const ids = query.keyword?.trim() ? await this.searchIds(actor, query.keyword) : undefined;
    const where = this.buildWhere(actor, query, ids);
    const rows = await this.prisma.reservation.findMany({
      where,
      orderBy: { startsAt: "desc" },
      take: 1000,
      include: {
        lab: { select: { name: true, roomCode: true } },
        user: { select: { name: true, className: true, grade: true } },
      },
    });
    const periodNames = await this.periodNames(rows.flatMap((r) => r.periodIds));
    const metas = await this.metasFor(rows.map((r) => r.id));
    const head = [
      "申请人", "班级/教研组", "年级", "实验室", "门牌号", "日期", "节次",
      "事由", "状态", "来源", "驳回原因", "审核人", "取消原因",
    ];
    const label: Record<string, string> = {
      pending: "待审核", approved: "已通过", rejected: "已驳回",
      cancelled: "已取消", expired: "已过期", completed: "已完成",
    };
    const source: Record<string, string> = {
      teacher: "教师预约", experiment_request: "学生自主实验",
      open_course: "开放课", legacy_migration: "迁移占用",
    };
    const body = rows.map((r) => {
      const m = metas.get(r.id);
      return [
        r.user?.name,
        r.user?.className,
        r.user?.grade,
        r.lab?.name,
        r.lab?.roomCode,
        r.date.toISOString().slice(0, 10),
        r.periodIds.map((p) => periodNames.get(p)).filter(Boolean).join("、"),
        r.remark,
        label[r.status] ?? r.status,
        source[r.source] ?? r.source,
        r.rejectReason ? REASON_TEXT[normalizeReason(r.rejectReason)] : "",
        m?.reviewed_by_name,
        m?.cancel_reason,
      ];
    });
    return csvDocument(head, body);
  }

  /** 旧入口保留：内部改走统一的取消逻辑，避免两套口径。 */
  async remove(actor: AuthUser, id: string, _confirm?: string, reason?: string) {
    return this.cancel(actor, id, { reason: reason || "管理员取消预约" });
  }

  /**
   * 真删除预约记录（软删，不丢历史）。
   * reservations_no_overlap 的 WHERE 带 `deleted_at IS NULL`，置位后时段自动释放，
   * 无需先取消；所有列表 / 详情 / 导出都以 deletedAt: null 收口，删除后立即可见。
   * 删除动作写 audit_logs，与取消区分开。
   */
  async purge(actor: AuthUser, id: string) {
    if (actor.role !== "admin") throw Errors.forbidden("仅管理员可删除预约记录");
    requireUuid(id, "预约编号");
    const row = await this.prisma.reservation.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, status: true, labId: true, date: true, periodIds: true },
    });
    if (!row) throw Errors.notFound("预约不存在或已删除");
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.reservation.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (result.count !== 1) throw Errors.conflict("预约已被删除");
      await this.audit.write(
        actor.id,
        "reservation_delete",
        "reservations",
        id,
        {
          status: row.status,
          lab_id: row.labId,
          date: row.date.toISOString().slice(0, 10),
          period_ids: row.periodIds,
        },
        tx,
      );
    });
    // 软删释放时段，同样触发候补递补
    this.maybePromoteWaitlist(row.status, "cancelled", row.labId, row.date);
    return { ok: true };
  }
}
