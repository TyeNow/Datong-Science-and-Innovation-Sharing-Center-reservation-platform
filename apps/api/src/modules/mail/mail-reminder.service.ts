import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../../common/prisma/prisma.service";
import { mailEnabled } from "../../common/config/mail";
import { MailNotifier } from "./mail-notifier";

/**
 * V2.2 · 实验会话提醒（邮件通道第三类触发）
 *
 * 口径：每天 07:00（北京时间）把「今天有实验会话」的学生发一封提醒。
 * 之前 notifySessionReminder 只有定义没有调用，邮件通道等于缺一类。
 *
 * 三条铁律：
 *  1. 未启用 SMTP 时直接返回，不查库、不打扰；
 *  2. 同一学生 + 同一会话 + 同一天只发一次（靠 email_deliveries 去重），
 *     定时任务重复触发或容器重启都不会造成重复打扰；
 *  3. 全程吞异常——提醒发不出去不能影响任何业务，也不能让定时任务崩掉。
 */
@Injectable()
export class MailReminderService {
  private readonly logger = new Logger(MailReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: MailNotifier,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_7AM, { name: "session_reminder", timeZone: "Asia/Shanghai" })
  async runDaily(): Promise<void> {
    await this.run();
  }

  /** 抽出可测的公开方法：手动触发与定时任务共用同一段逻辑。 */
  async run(): Promise<{ sent: number; skipped: number }> {
    if (!mailEnabled()) return { sent: 0, skipped: 0 };
    let sent = 0;
    let skipped = 0;
    try {
      const today = new Date();
      const dayKey = today.toISOString().slice(0, 10);
      const dayStart = new Date(`${dayKey}T00:00:00.000Z`);
      const dayEnd = new Date(`${dayKey}T23:59:59.999Z`);

      const sessions = await this.prisma.v2Session.findMany({
        where: {
          sessionDate: { gte: dayStart, lte: dayEnd },
          status: { in: ["planned", "in_progress"] },
        },
        select: { id: true, studentId: true, labId: true },
        take: 500,
      });
      if (sessions.length === 0) return { sent: 0, skipped: 0 };

      // V2Session 只有标量外键，没有 Prisma 关联对象，这里手动批量取名字，
      // 避免 N+1，也避免为了一个提醒去改 User/Lab 的关系定义。
      const studentIds = [...new Set(sessions.map((s) => s.studentId))];
      const labIds = [...new Set(sessions.map((s) => s.labId).filter((v): v is string => Boolean(v)))];
      // 已软删学生 / 实验室不再进入提醒：与全库用户查询口径一致（deletedAt: null）。
      const [students, labs] = await Promise.all([
        this.prisma.user.findMany({
          where: { id: { in: studentIds }, deletedAt: null },
          select: { id: true, name: true },
        }),
        labIds.length
          ? this.prisma.lab.findMany({ where: { id: { in: labIds }, deletedAt: null }, select: { id: true, name: true } })
          : Promise.resolve([] as { id: string; name: string }[]),
      ]);
      const studentName = new Map(students.map((u) => [u.id, u.name]));
      const labName = new Map(labs.map((l) => [l.id, l.name]));

      // 一次查出本批次所有会话当天已成功投递的 resourceId，用 Set 去重，
      // 替代原先「每个会话一次 count」的 N+1（最多 500 次往返）。
      const delivered = await this.prisma.emailDelivery.findMany({
        where: {
          event: "session_reminder",
          status: "sent",
          sentAt: { gte: dayStart, lte: dayEnd },
          resourceId: { in: sessions.map((s) => s.id) },
        },
        select: { resourceId: true },
      });
      const deliveredIds = new Set(delivered.map((d) => d.resourceId));

      for (const s of sessions) {
        // 去重：同一会话同一天已成功发过就跳过
        if (deliveredIds.has(s.id)) {
          skipped += 1;
          continue;
        }
        await this.notifier.notifySessionReminderWithResource({
          studentId: s.studentId,
          studentName: studentName.get(s.studentId) ?? "同学",
          labName: (s.labId ? labName.get(s.labId) : undefined) ?? "实验室",
          sessionDate: dayKey,
          periods: "以预约节次为准",
          resourceId: s.id,
        });
        sent += 1;
      }
      if (sent > 0) this.logger.log(`会话提醒：发出 ${sent} 封，跳过 ${skipped} 封`);
      return { sent, skipped };
    } catch (err) {
      this.logger.warn(`会话提醒定时任务异常（已忽略）：${(err as Error).message}`);
      return { sent, skipped };
    }
  }
}
