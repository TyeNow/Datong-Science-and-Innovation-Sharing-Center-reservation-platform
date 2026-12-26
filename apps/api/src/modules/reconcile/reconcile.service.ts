import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { hostname } from "os";
import { PrismaService } from "../../common/prisma/prisma.service";
import { HolidaysService } from "../holidays/holidays.service";
import { NotificationsRepository } from "../notifications/notifications.repository";

const JOBS = [
  "sla_scan",
  "reservation_expire",
  "occupancy_complete",
  "course_close",
  "course_complete",
] as const;

@Injectable()
export class ReconcileService implements OnModuleInit {
  private readonly logger = new Logger(ReconcileService.name);
  private readonly owner = `${hostname()}-${process.pid}`;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notes: NotificationsRepository,
    private readonly holidays: HolidaysService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!process.env.DATABASE_URL) return;
    await this.runAll();
    // 启动时先清一次：重启往往是问题堆积后的动作，此时清最划算
    await this.pruneRuns();
  }

  @Interval(5 * 60 * 1000)
  async tick(): Promise<void> {
    await this.runAll();
    await this.pruneRuns();
  }

  /**
   * 清理历史对账记录。
   *
   * 为什么要清：reconcile_runs 每 5 分钟 × 5 个 job 各写一行，
   * 一天就是 1440 行，一年 52 万行 —— 表只增不减，实测已积累 1.1 万行。
   * 这些行的价值只在"最近发生了什么"，历史没有留存意义。
   *
   * 策略：保留最近 7 天 + 最多 2000 行（两个条件取更严格的那个）。
   * 只删已结束的（status != running），避免删掉正在跑的任务。
   */
  private async pruneRuns(): Promise<void> {
    try {
      await this.prisma.$executeRaw`
        DELETE FROM reconcile_runs
         WHERE status <> 'running'
           AND started_at < now() - interval '7 days'
      `;
      // 行数兜底：即使还没到 7 天，行数超限也删最旧的
      await this.prisma.$executeRaw`
        DELETE FROM reconcile_runs
         WHERE id IN (
           SELECT id FROM reconcile_runs
            WHERE status <> 'running'
            ORDER BY started_at DESC
            OFFSET 2000
         )
      `;
    } catch (err) {
      // 清理失败不影响定时任务本身
      this.logger.warn(`清理历史对账记录失败：${(err as Error).message}`);
    }
  }

  async runAll(): Promise<void> {
    for (const job of JOBS) {
      try {
        await this.runJob(job);
      } catch (err) {
        this.logger.error(job, err as Error);
      }
    }
  }

  private async acquire(jobName: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ job_name: string }>>`
      UPDATE reconcile_leases
      SET owner_id = ${this.owner}, lease_until = now() + interval '4 minutes', updated_at = now()
      WHERE job_name = ${jobName} AND lease_until < now()
      RETURNING job_name
    `;
    return rows.length === 1;
  }

  private async runJob(jobName: (typeof JOBS)[number]): Promise<void> {
    if (!(await this.acquire(jobName))) return;
    const run = await this.prisma.reconcileRun.create({
      data: { jobName, status: "running" },
    });
    try {
      const processed = await this.execute(jobName);
      await this.prisma.reconcileRun.update({
        where: { id: run.id },
        data: { status: "succeeded", processedCount: processed, finishedAt: new Date() },
      });
    } catch (err) {
      await this.prisma.reconcileRun.update({
        where: { id: run.id },
        data: {
          status: "failed",
          lastError: (err as Error).message,
          retryCount: { increment: 1 },
          finishedAt: new Date(),
        },
      });
      const admins = await this.prisma.user.findMany({
        where: { role: "admin", status: "active", deletedAt: null },
      });
      const day = new Date().toISOString().slice(0, 10);
      for (const admin of admins) {
        await this.notes.insertIgnore(this.prisma, {
          userId: admin.id,
          event: "job_failed",
          resourceType: "job",
          resourceId: run.id,
          dedupeKey: `admin:job_failed:${jobName}:${day}`,
          title: "定时任务失败",
          body: jobName,
        });
      }
      throw err;
    }
  }

  private async execute(jobName: (typeof JOBS)[number]): Promise<number> {
    if (jobName === "sla_scan") {
      // 假期表可能被管理员随时改动，也可能有人直接改库。每轮扫描先按当前假期
      // 重算在途申请的截止日并撤销误报的逾期，再判超时，避免假期里被误标逾期。
      await this.holidays.resyncPendingDue();
      // 软删除的申请仍可能是 pending + 逾期，但不能被对账标记逾期、更不能给管理员发幽灵通知。
      const due = await this.prisma.experimentRequest.findMany({
        where: { status: "pending", slaOverdue: false, dueAt: { lt: new Date() }, deletedAt: null },
      });
      for (const row of due) {
        await this.prisma.experimentRequest.update({
          where: { id: row.id },
          data: { slaOverdue: true },
        });
        const admins = await this.prisma.user.findMany({
          where: { role: "admin", status: "active", deletedAt: null },
        });
        for (const admin of admins) {
          await this.notes.insertIgnore(this.prisma, {
            userId: admin.id,
            event: "sla_overdue",
            resourceType: "experiment_request",
            resourceId: row.id,
            dedupeKey: `admin:sla_overdue:${row.id}`,
            title: "自主实验逾期",
            body: row.title,
          });
        }
      }
      return due.length;
    }
    if (jobName === "reservation_expire") {
      // 已软删的预约不参与状态流转（回收站里应保留删除时的原状态）。
      const r = await this.prisma.reservation.updateMany({
        where: { status: "pending", startsAt: { lt: new Date() }, deletedAt: null },
        data: { status: "expired" },
      });
      return r.count;
    }
    if (jobName === "occupancy_complete") {
      const r = await this.prisma.reservation.updateMany({
        where: { status: "approved", endsAt: { lte: new Date() }, deletedAt: null },
        data: { status: "completed" },
      });
      return r.count;
    }
    if (jobName === "course_close") {
      const r = await this.prisma.course.updateMany({
        where: { status: "published", signupCloseAt: { lte: new Date() }, deletedAt: null },
        data: { status: "signup_closed" },
      });
      return r.count;
    }
    const closing = await this.prisma.course.findMany({
      where: {
        status: { in: ["published", "signup_closed"] },
        endsAt: { lte: new Date() },
        deletedAt: null,
      },
    });
    for (const c of closing) {
      await this.prisma.course.update({ where: { id: c.id }, data: { status: "completed" } });
      if (c.reservationId) {
        await this.prisma.reservation.updateMany({
          where: { id: c.reservationId, status: "approved" },
          data: { status: "completed" },
        });
      }
    }
    return closing.length;
  }

  async list() {
    const [runs, leases] = await Promise.all([
      this.prisma.reconcileRun.findMany({ orderBy: { startedAt: "desc" }, take: 50 }),
      this.prisma.reconcileLease.findMany(),
    ]);
    return { runs, leases };
  }
}
