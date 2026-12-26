import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requestHash } from "../../common/utils/hash";
import { parsePage } from "../../common/utils/pagination";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsService } from "../labs/labs.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsService } from "../periods/periods.service";
import { resolveRange } from "../../common/utils/period-range";
import { CreateWaitlistDto } from "./dto/reservation.dto";
import { insertReservation } from "./occupancy.util";
import { canCancelWaitlist, canJoinWaitlist, pickNextWaitlist } from "./waitlist.logic";

type Q = Record<string, string | undefined>;

/**
 * 预约候补/排队服务（V2.9.5）。
 * 候补独立成表，不碰 reservations 的 GiST 时段排他约束；
 * 时段释放后按 created_at FIFO 尝试转正为正式预约。
 * 全程与签到/到场核验无关。
 */
@Injectable()
export class ReservationWaitlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labs: LabsService,
    private readonly periods: PeriodsService,
    private readonly idem: IdempotencyService,
    private readonly notes: NotificationsRepository,
  ) {}

  /** 加入候补：时段被占满时的排队入口。教师/管理员可为本人或指定对象排队。 */
  async join(actor: AuthUser, dto: CreateWaitlistDto) {
    if (actor.role === "student") throw Errors.forbidden();
    if (dto.on_behalf_of_user_id && actor.role !== "admin") throw Errors.forbidden();
    const endpoint = "POST /reservations/waitlist";
    const hash = requestHash("POST", "/api/v1/reservations/waitlist", dto);
    return this.prisma.$transaction(async (tx) => {
      const began = await this.idem.begin(tx, actor.id, dto.client_token, endpoint, hash);
      if (began.kind === "replay") return began.body;

      let userId = actor.id;
      if (dto.on_behalf_of_user_id) {
        const target = await tx.user.findFirst({
          where: { id: dto.on_behalf_of_user_id, deletedAt: null, status: "active" },
          select: { id: true },
        });
        if (!target) throw Errors.validation("候补对象不存在或账号不可用");
        userId = target.id;
      }
      await this.labs.requireBookable(dto.lab_id);
      const periods = await this.periods.loadMany(dto.period_ids);
      const { startsAt, endsAt } = resolveRange(dto.date, dto.period_ids, periods);

      // 去重：同一用户+实验室+日期+节次只允许一条活跃候补
      const activeCount = await tx.reservationWaitlist.count({
        where: {
          userId, labId: dto.lab_id,
          date: new Date(dto.date),
          periodIds: { equals: dto.period_ids },
          status: "waiting",
        },
      });
      if (!canJoinWaitlist({ activeCount })) throw Errors.conflict("该时段已在候补队列中");

      let row;
      try {
        row = await tx.reservationWaitlist.create({
          data: {
            labId: dto.lab_id,
            userId,
            date: new Date(dto.date),
            periodIds: dto.period_ids,
            startsAt,
            endsAt,
            status: "waiting",
            clientToken: dto.client_token,
            remark: dto.remark ?? null,
          },
        });
      } catch (err) {
        const mapped = mapPgError(err);
        if (mapped?.code === 40912 || (err as { code?: string }).code === "P2002") {
          throw Errors.conflict("该时段已在候补队列中");
        }
        throw mapped || err;
      }
      await this.notes.insertIgnore(tx, {
        userId,
        event: "waitlist_joined",
        resourceType: "waitlist",
        resourceId: row.id,
        dedupeKey: `${userId}:waitlist_joined:waitlist:${row.id}`,
        title: "已进入候补",
        body: "时段释放后将按先后顺序自动通知你",
      });
      const body = this.publicRow(row);
      await this.idem.complete(tx, actor.id, dto.client_token, 201, body, {
        type: "waitlist", id: row.id,
      });
      return body;
    });
  }

  /** 候补列表：学生只看自己，教师管理员可带 user_id 过滤或看全部。 */
  async list(actor: AuthUser, q: Q) {
    const { page, limit, skip } = parsePage(q.page, q.limit);
    const where: Prisma.ReservationWaitlistWhereInput = {};
    if (actor.role === "student" || actor.role === "teacher") where.userId = actor.id;
    else if (q.user_id) where.userId = q.user_id;
    if (q.status && ["waiting", "promoted", "cancelled"].includes(q.status)) where.status = q.status;
    const [items, total] = await Promise.all([
      this.prisma.reservationWaitlist.findMany({
        where,
        orderBy: { createdAt: "asc" },
        skip,
        take: limit,
      }),
      this.prisma.reservationWaitlist.count({ where }),
    ]);
    return { items: items.map((r) => this.publicRow(r)), total, page, limit };
  }

  /** 取消候补：仅本人或管理员；已转正/已取消不可重复取消。 */
  async cancel(actor: AuthUser, id: string) {
    const row = await this.prisma.reservationWaitlist.findUnique({ where: { id } });
    if (!row) throw Errors.notFound("候补记录不存在");
    if (actor.role !== "admin" && row.userId !== actor.id) throw Errors.forbidden();
    if (!canCancelWaitlist(row.status)) throw Errors.conflict("该候补已处理，不能取消");
    const updated = await this.prisma.reservationWaitlist.update({
      where: { id },
      data: { status: "cancelled" },
    });
    return this.publicRow(updated);
  }

  /**
   * 时段释放后尝试 FIFO 转正（旁路调用，失败不影响主业务）。
   * 扫描该实验室+日期最早的 waiting 候补，尝试插入正式预约；
   * 冲突则跳过该条继续找下一条（该时段的候补可能仍被别的占用挡住）。
   */
  async promoteAvailable(labId: string, date: Date): Promise<void> {
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    const nextDay = new Date(day);
    nextDay.setDate(nextDay.getDate() + 1);
    const candidates = await this.prisma.reservationWaitlist.findMany({
      where: {
        labId,
        date: { gte: day, lt: nextDay },
        status: "waiting",
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    const picked = pickNextWaitlist(
      candidates.map((c) => ({
        ...c,
        date: c.date.toISOString().slice(0, 10),
        created_at: c.createdAt.toISOString(),
      })),
    );
    if (!picked) return;
    // 按 FIFO 从最早开始逐条尝试，直到有一条成功占到位
    const ordered = candidates.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (const cand of ordered) {
      const promoted = await this.tryPromote(cand);
      if (promoted) return; // 一次释放通常只空出一个时段，转一位即可
    }
  }

  private async tryPromote(cand: {
    id: string; userId: string; labId: string; date: Date;
    periodIds: string[]; startsAt: Date; endsAt: Date;
  }): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.reservationWaitlist.updateMany({
          where: { id: cand.id, status: "waiting" },
          data: { status: "promoted" },
        });
        if (claimed.count !== 1) return; // 已被其他进程转正/取消
        const reservation = await insertReservation(tx, {
          labId: cand.labId,
          userId: cand.userId,
          date: cand.date,
          periodIds: cand.periodIds,
          startsAt: cand.startsAt,
          endsAt: cand.endsAt,
          status: "pending", // 转正为待审，仍走既有审核流程
          source: "teacher",
        });
        await tx.reservationWaitlist.update({
          where: { id: cand.id },
          data: { promotedReservationId: reservation.id },
        });
        this.notes.insertIgnore(tx, {
          userId: cand.userId,
          event: "waitlist_promoted",
          resourceType: "waitlist",
          resourceId: cand.id,
          dedupeKey: `${cand.userId}:waitlist_promoted:waitlist:${cand.id}`,
          title: "候补已转正",
          body: "你排队的时段已空出，预约已自动转为待审",
        }).catch(() => undefined);
      });
      return true;
    } catch {
      // 转正冲突（别的占用抢先）或异常：把状态回退为 waiting，继续下一位
      await this.prisma.reservationWaitlist.updateMany({
        where: { id: cand.id, status: "promoted", promotedReservationId: null },
        data: { status: "waiting" },
      }).catch(() => undefined);
      return false;
    }
  }

  private publicRow(r: {
    id: string; labId: string; userId: string; date: Date; periodIds: string[];
    status: string; remark: string | null; createdAt: Date; promotedReservationId: string | null;
  }) {
    return {
      id: r.id,
      lab_id: r.labId,
      user_id: r.userId,
      date: r.date.toISOString().slice(0, 10),
      period_ids: r.periodIds,
      status: r.status,
      remark: r.remark,
      created_at: r.createdAt,
      promoted_reservation_id: r.promotedReservationId,
    };
  }
}
