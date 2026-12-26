import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service";
import { MailService } from "./mail.service";
import {
  adminPendingMail,
  digestMail,
  reviewResultMail,
  sessionReminderMail,
  showcaseDeletionMail,
} from "./mail.templates";
import { siteUrl } from "./mail-account.service";

/**
 * V2.1 · 业务侧邮件通知入口
 *
 * 其他模块要发邮件，一律调这里，不要直接用 MailService。
 * 好处：限流、留痕、失败降级、收件人筛选只有一处实现，不会各写各的。
 *
 * 铁律：**任何方法都不抛异常**。
 * 通知发不出去是"少了一封信"，不是"业务失败了"。
 * 业务代码调用时不需要 try/catch，也不应该因为发信失败而回滚业务操作。
 */
@Injectable()
export class MailNotifier {
  private readonly logger = new Logger(MailNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** 管理员待审提醒（预约 / 自主实验 / 共建）。 */
  async notifyAdminsPending(input: {
    kind: "预约" | "自主实验" | "共建";
    applicant: string;
    detail: string;
    resourceType: string;
    resourceId: string;
  }): Promise<void> {
    await this.guard(async () => {
      const admins = await this.prisma.user.findMany({
        where: { role: "admin", status: "active", deletedAt: null },
        select: { id: true },
      });
      if (admins.length === 0) return;
      const tpl = adminPendingMail({
        kind: input.kind,
        applicant: input.applicant,
        detail: input.detail,
        siteUrl: siteUrl(),
      });
      await this.mail.sendToUsers(
        admins.map((a) => a.id),
        () => ({
          subject: tpl.subject,
          html: tpl.html,
          template: "admin_pending",
          event: `admin_pending_${input.kind}`,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
        }),
      );
    });
  }

  /** 审核结果通知（发给申请人）。 */
  async notifyReviewResult(input: {
    kind: "预约" | "自主实验" | "注册";
    applicant: string;
    applicantId: string;
    approved: boolean;
    detail: string;
  }): Promise<void> {
    await this.guard(async () => {
      const tpl = reviewResultMail({
        kind: input.kind,
        applicant: input.applicant,
        approved: input.approved,
        detail: input.detail,
        siteUrl: siteUrl(),
      });
      await this.mail.send(
        {
          to: "",
          subject: tpl.subject,
          html: tpl.html,
          template: "review_result",
          event: `review_result_${input.kind}`,
        },
        input.applicantId,
      );
    });
  }

  /** V2.2 · 成果删除申请审核结果（发给申请人）。 */
  async notifyShowcaseDeletion(input: {
    applicantId: string;
    applicant: string;
    showcaseTitle: string;
    approved: boolean;
    detail: string;
  }): Promise<void> {
    await this.guard(async () => {
      const tpl = showcaseDeletionMail({
        applicant: input.applicant,
        showcaseTitle: input.showcaseTitle,
        approved: input.approved,
        detail: input.detail,
        siteUrl: siteUrl(),
      });
      await this.mail.send(
        {
          to: "",
          subject: tpl.subject,
          html: tpl.html,
          template: "showcase_deletion",
          event: `showcase_deletion_${input.approved ? "approved" : "rejected"}`,
        },
        input.applicantId,
      );
    });
  }

  /** 实验会话提醒（预约当天早上发给学生）。 */
  async notifySessionReminder(input: {
    studentId: string;
    studentName: string;
    labName: string;
    sessionDate: string;
    periods: string;
    resourceId?: string;
  }): Promise<void> {
    await this.guard(async () => {
      const tpl = sessionReminderMail({
        student: input.studentName,
        labName: input.labName,
        sessionDate: input.sessionDate,
        periods: input.periods,
        siteUrl: siteUrl(),
      });
      await this.mail.send(
        {
          to: "",
          subject: tpl.subject,
          html: tpl.html,
          template: "session_reminder",
          event: "session_reminder",
          resourceType: input.resourceId ? "session" : undefined,
          resourceId: input.resourceId,
        },
        input.studentId,
      );
    });
  }

  /** V2.2 定时提醒入口：语义同上，显式带会话 ID 便于投递去重。 */
  async notifySessionReminderWithResource(
    input: Parameters<MailNotifier["notifySessionReminder"]>[0] & { resourceId: string },
  ): Promise<void> {
    await this.notifySessionReminder(input);
  }

  /**
   * 家长简报邮件。
   * 收件人是订阅记录里的邮箱（不一定是系统用户），所以直接按地址发。
   */
  async notifyDigest(input: {
    studentName: string;
    period: string;
    highlights: string[];
    digestUrl: string;
    recipient: string;
  }): Promise<void> {
    await this.guard(async () => {
      const tpl = digestMail({
        student: input.studentName,
        period: input.period,
        highlights: input.highlights,
        siteUrl: siteUrl(),
        digestUrl: input.digestUrl,
      });
      await this.mail.send({
        to: input.recipient,
        subject: tpl.subject,
        html: tpl.html,
        template: "digest",
        event: "digest",
      });
    });
  }

  /**
   * 统一兜底：把任何异常吞掉并记日志。
   * 这样业务代码调用通知时可以完全不用担心"通知会不会让我的操作失败"。
   */
  private async guard(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.logger.warn(`邮件通知发送异常（已忽略，不影响业务流程）：${(err as Error).message}`);
    }
  }
}
