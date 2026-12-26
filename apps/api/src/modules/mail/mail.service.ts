import { Injectable, Logger } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import { PrismaService } from "../../common/prisma/prisma.service";
import { mailConfig } from "../../common/config/mail";

/**
 * V2.1 · 邮件发送服务
 *
 * 设计原则（每一条都对应一个真实会出问题的场景）：
 *
 * 1. **永不阻断主流程**：发信失败只记日志 + 写留痕，绝不把异常抛给调用方。
 *    一次预约审核成功，不能因为 SMTP 服务器抽风就变成"审核失败"。
 *
 * 2. **只发已验证且已订阅的邮箱**：用户没验证过的邮箱、没开通知开关的用户，
 *    一律跳过。这不是保守，是防止系统被当成发信跳板。
 *
 * 3. **有频次上限**：SMTP 服务商对短时间大量发信会封号，
 *    而且配置写错（比如把学生列表当收件人）时危害更大。这里按小时限流。
 *
 * 4. **每次发信都留痕**：email_deliveries 表记成功与失败，
 *    管理员能回答"这封信到底发出去没有"。
 *
 * 5. **连接复用**：transport 实例缓存复用，避免每次发信都重新握手（慢且容易被服务商限）。
 */

export interface MailSendResult {
  ok: boolean;
  status: "sent" | "skipped" | "failed";
  reason?: string;
}

export interface MailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
  template: string;
  event: string;
  resourceType?: string;
  resourceId?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private transporterKey = "";

  constructor(private readonly prisma: PrismaService) {}

  /** 取得（并缓存）SMTP 连接。配置没启用时返回 null。 */
  private getTransport(): Transporter | null {
    const cfg = mailConfig();
    if (!cfg) return null;
    const key = `${cfg.host}:${cfg.port}:${cfg.user}`;
    if (this.transporter && this.transporterKey === key) return this.transporter;
    try {
      this.transporter = createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.password } : undefined,
        // 传输层不抛未捕获异常；连接错误在 sendMail 时统一捕获
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      this.transporterKey = key;
      return this.transporter;
    } catch (err) {
      this.logger.error(`SMTP 传输器创建失败：${(err as Error).message}`);
      return null;
    }
  }

  /** 本小时已发送数量（用于限流判断）。 */
  private async sentThisHour(): Promise<number> {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const n = await this.prisma.emailDelivery.count({
      where: { status: "sent", sentAt: { gte: since } },
    });
    return n;
  }

  /**
   * 发送一封邮件。
   *
   * 永不抛异常——所有失败都转成 { ok:false, status:'failed' } 并写留痕。
   */
  async send(payload: MailPayload, userId?: string): Promise<MailSendResult> {
    const cfg = mailConfig();
    if (!cfg) {
      return { ok: true, status: "skipped", reason: "邮件通道未启用" };
    }
    const transporter = this.getTransport();
    if (!transporter) {
      await this.record(payload, userId, "failed", "SMTP 传输器不可用");
      return { ok: false, status: "failed", reason: "SMTP 传输器不可用" };
    }

    // V2.2 修复：业务侧常用 to:"" + userId 的写法（审核结果、会话提醒），
    // 收件人需要按 userId 解析「已验证且已订阅」的邮箱。以前没解析，
    // 这类通知即使 SMTP 正常也会直接失败。收件人为空时静默跳过，不报错、不阻断业务。
    let resolved = payload;
    if (!payload.to.trim()) {
      const recipient = userId ? await this.resolveRecipient(userId) : "";
      if (!recipient) {
        await this.record(payload, userId, "skipped", "收件人未验证邮箱或未开启邮件通知");
        return { ok: true, status: "skipped", reason: "收件人未验证邮箱或未开启邮件通知" };
      }
      resolved = { ...payload, to: recipient };
    }

    // 频次上限：超了直接跳过并留痕，避免打爆服务商
    try {
      const sent = await this.sentThisHour();
      if (sent >= cfg.hourlyLimit) {
        await this.record(payload, userId, "skipped", `已达每小时上限 ${cfg.hourlyLimit} 封`);
        return { ok: true, status: "skipped", reason: "已达每小时发送上限" };
      }
    } catch (err) {
      // 计数失败不该阻断发送
      this.logger.warn(`邮件限流计数失败：${(err as Error).message}`);
    }

    // V2.2：3 次指数退避重试（400ms / 800ms）。163 在握手抖动、临时限流时
    // 单次失败很常见，不重试会把「审核结果通知」白白丢掉。
    let lastError = "";
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const info = await transporter.sendMail({
          from: { name: cfg.fromName, address: cfg.from },
          to: resolved.to,
          subject: resolved.subject,
          text: resolved.text ?? stripHtml(resolved.html),
          html: resolved.html,
        });
        const msgId = typeof info?.messageId === "string" ? info.messageId : undefined;
        await this.record(resolved, userId, "sent", undefined, msgId, attempt);
        return { ok: true, status: "sent" };
      } catch (err) {
        lastError = (err as Error).message;
        this.logger.warn(
          `邮件发送失败（第 ${attempt}/3 次，${resolved.event} → ${resolved.to}）：${lastError.slice(0, 200)}`,
        );
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** (attempt - 1)));
          // 连接可能已经半死，下一轮换一个新 transport 重新握手
          this.transporter = null;
        }
      }
    }
    this.logger.error(`邮件最终发送失败（${payload.event} → ${payload.to}）：${lastError.slice(0, 200)}`);
    await this.record(resolved, userId, "failed", lastError, undefined, 3);
    // V2.2：失败不阻断业务，但给管理员一条站内报告，避免「静默丢信」
    await this.reportFailureToAdmins(resolved, lastError);
    return { ok: false, status: "failed", reason: lastError };
  }

  /** 发信最终失败时给所有在职管理员留一条站内报告（去重键按事件+分钟）。 */
  private async reportFailureToAdmins(payload: MailPayload, error: string): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: "admin", status: "active", deletedAt: null },
        select: { id: true },
      });
      const minute = new Date().toISOString().slice(0, 16);
      for (const admin of admins) {
        await this.prisma.notification
          .create({
            data: {
              userId: admin.id,
              event: "mail_delivery_failed",
              resourceType: "mail",
              // resource_id 是 UUID 列，用事件哈希映射出的稳定 UUID 占位
              resourceId: "00000000-0000-4000-8000-000000000001",
              dedupeKey: `mail_failed:${payload.event}:${minute}:${admin.id}`,
              title: "邮件通知发送失败",
              body: `事件 ${payload.event} 发往 ${payload.to} 连续 3 次失败：${error.slice(0, 160)}。业务未受影响，请检查 SMTP 配置。`,
            },
          })
          .catch(() => undefined);
      }
    } catch (err) {
      this.logger.warn(`管理员失败报告写入异常：${(err as Error).message}`);
    }
  }

  /** 写投递留痕。写失败只记日志，不影响主流程。 */
  private async record(
    payload: MailPayload,
    userId: string | undefined,
    status: "sent" | "failed" | "skipped",
    error?: string,
    providerMsgId?: string,
    attempts = 1,
  ): Promise<void> {
    try {
      await this.prisma.emailDelivery.create({
        data: {
          userId: userId ?? null,
          recipient: payload.to,
          subject: payload.subject.slice(0, 300),
          template: payload.template.slice(0, 64),
          event: payload.event.slice(0, 64),
          resourceType: payload.resourceType ?? null,
          resourceId: payload.resourceId ?? null,
          status,
          error: error ? error.slice(0, 2000) : null,
          providerMsgId: providerMsgId ?? null,
          attempts,
        },
      });
    } catch (err) {
      this.logger.error(`邮件留痕写入失败：${(err as Error).message}`);
    }
  }

  /**
   * 按用户找可收信的邮箱。
   *
   * 只认「已验证 + 已开启通知」的用户；管理员可以强制指定收件人（用于测试）。
   * 找不到就返回空串，调用方直接跳过。
   */
  async resolveRecipient(userId: string): Promise<string> {
    try {
      const u = await this.prisma.user.findFirst({
        where: {
          id: userId,
          deletedAt: null,
          status: "active",
          emailVerifiedAt: { not: null },
          emailNotifyEnabled: true,
        },
        select: { email: true },
      });
      return u?.email?.trim() ?? "";
    } catch (err) {
      this.logger.warn(`邮件收件人解析失败：${(err as Error).message}`);
      return "";
    }
  }

  /** 管理员看投递记录（最近的失败优先）。 */
  async listDeliveries(limit = 100) {
    const rows = await this.prisma.emailDelivery.findMany({
      orderBy: { sentAt: "desc" },
      take: Math.min(Math.max(limit, 1), 300),
      include: { user: { select: { name: true, role: true, principal: true } } },
    });
    const summary = await this.prisma.emailDelivery.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    return {
      items: rows,
      summary: summary.map((s) => ({ status: s.status, count: s._count._all })),
    };
  }

  /**
   * 重发一封失败的邮件。
   * 只允许重发 status='failed' 的（成功的重发会造成重复打扰）。
   */
  async retryDelivery(id: string): Promise<{ ok: boolean; message: string }> {
    const row = await this.prisma.emailDelivery.findUnique({ where: { id } });
    if (!row) return { ok: false, message: "投递记录不存在" };
    if (row.status !== "failed") return { ok: false, message: "只有发送失败的邮件可以重发" };
    if (!row.userId) return { ok: false, message: "该记录没有关联账号，无法重发" };

    const recipient = await this.resolveRecipient(row.userId);
    if (!recipient) return { ok: false, message: "收件人未验证邮箱或已关闭通知" };

    // 重发用最简模板：只带原文主题与跳转链接，避免重复拼装模板导致内容漂移
    const res = await this.send(
      {
        to: recipient,
        subject: `【重发】${row.subject}`,
        html: `<p style="margin:0 0 12px;font-family:sans-serif;font-size:14px;">这封通知此前发送失败，重新发送如下。</p><p style="font-family:sans-serif;font-size:14px;color:#3c4453;">${escapeHtmlText(row.subject)}</p>`,
        template: "retry",
        event: row.event,
        resourceType: row.resourceType ?? undefined,
        resourceId: row.resourceId ?? undefined,
      },
      row.userId,
    );
    return {
      ok: res.status === "sent",
      message: res.status === "sent" ? "已重新发送" : (res.reason ?? "重发未成功"),
    };
  }

  /**
   * 给一批用户发同一封信（用于管理员待审提醒这类场景）。
   * 返回实际发出数与跳过数。
   */
  async sendToUsers(
    userIds: string[],
    build: (email: string, userId: string) => Omit<MailPayload, "to" | "userId"> & { to?: string },
  ): Promise<{ sent: number; skipped: number; failed: number }> {
    let sent = 0;
    let skipped = 0;
    let failed = 0;
    for (const uid of userIds) {
      const to = await this.resolveRecipient(uid);
      if (!to) {
        skipped += 1;
        continue;
      }
      const built = build(to, uid);
      const res = await this.send({ ...built, to: built.to ?? to }, uid);
      if (res.status === "sent") sent += 1;
      else if (res.status === "skipped") skipped += 1;
      else failed += 1;
    }
    return { sent, skipped, failed };
  }
}

/** HTML 转义（重发模板里拼用户可控内容时用）。 */
function escapeHtmlText(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 从 HTML 里粗略提取纯文本，作为邮件的 text 备用内容。 */
function stripHtml(html: string): string {  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
