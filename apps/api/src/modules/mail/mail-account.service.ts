import { Injectable, Logger } from "@nestjs/common";
import { createHash, randomInt } from "crypto";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthUser } from "../../common/guards/auth.types";
import { Errors } from "../../common/errors/app-error";
import { isValidEmail, mailEnabled } from "../../common/config/mail";
import { MailService } from "./mail.service";
import { verifyCodeMail } from "./mail.templates";

/**
 * V2.1 · 邮箱绑定与验证
 *
 * 核心是"归属验证"：填了邮箱不算数，收到验证码才算。
 *
 * 防滥用措施：
 * - 同一用户 10 分钟内只能申请 1 次验证码（防轰炸收件箱）；
 * - 验证码只存哈希，库里泄露了也拿不到明文码；
 * - 验证码 10 分钟过期、最多试 5 次；
 * - 已被别的账号占用的邮箱（已验证）直接拒绝。
 */

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_INTERVAL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

@Injectable()
export class MailAccountService {
  private readonly logger = new Logger(MailAccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** 通道状态（前端据此决定是否展示绑定入口）。 */
  status() {
    return {
      enabled: mailEnabled(),
      // 没启用时直接说明，避免用户填完邮箱却永远收不到
      hint: mailEnabled()
        ? "绑定并验证邮箱后，可接收审核结果与实验提醒等邮件通知。"
        : "邮件通道未启用（服务端未配置 SMTP），暂无法绑定。",
    };
  }

  /** 我当前的邮箱状态。 */
  async accountInfo(user: AuthUser) {
    const u = await this.prisma.user.findFirst({
      where: { id: user.id, deletedAt: null },
      select: {
        email: true,
        emailVerifiedAt: true,
        emailNotifyEnabled: true,
      },
    });
    return {
      email: u?.email ?? null,
      verified: !!u?.emailVerifiedAt,
      notifyEnabled: !!u?.emailNotifyEnabled,
      channelEnabled: mailEnabled(),
    };
  }

  /** 发送验证码。 */
  async sendVerifyCode(user: AuthUser, rawEmail: string) {
    if (!mailEnabled()) {
      throw Errors.validation("邮件通道未启用，无法绑定邮箱");
    }
    const email = rawEmail.trim().toLowerCase();
    if (!isValidEmail(email)) throw Errors.validation("邮箱格式不正确");

    // 已被其他账号验证占用的邮箱，拒绝
    const taken = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
        emailVerifiedAt: { not: null },
        deletedAt: null,
        NOT: { id: user.id },
      },
      select: { id: true },
    });
    if (taken) throw Errors.conflict("该邮箱已被其他账号绑定");

    // 频次限制：10 分钟一次
    const recent = await this.prisma.emailVerification.findFirst({
      where: {
        userId: user.id,
        createdAt: { gte: new Date(Date.now() - RESEND_INTERVAL_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (recent) {
      const waitSec = Math.ceil(
        (recent.createdAt.getTime() + RESEND_INTERVAL_MS - Date.now()) / 1000,
      );
      throw Errors.validation(`验证码发送过于频繁，请 ${waitSec} 秒后再试`);
    }

    const code = String(randomInt(100000, 1000000));
    const codeHash = hashCode(code);

    // 同邮箱的旧验证码作废
    await this.prisma.emailVerification.updateMany({
      where: { userId: user.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await this.prisma.emailVerification.create({
      data: {
        userId: user.id,
        email,
        codeHash,
        purpose: "bind",
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    });

    const base = siteUrl();
    const tpl = verifyCodeMail({ email, code, siteUrl: base });
    const res = await this.mail.send(
      {
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        template: "verify_code",
        event: "email_verify_code",
      },
      user.id,
    );
    if (res.status === "failed") {
      throw Errors.internal("验证码邮件发送失败，请稍后再试");
    }
    return { ok: true, sent: res.status === "sent", expiresInSec: CODE_TTL_MS / 1000 };
  }

  /** 校验验证码并完成绑定。 */
  async verify(user: AuthUser, rawEmail: string, rawCode: string) {
    const email = rawEmail.trim().toLowerCase();
    const code = rawCode.trim();
    if (!email || !code) throw Errors.validation("请填写邮箱与验证码");

    const row = await this.prisma.emailVerification.findFirst({
      where: { userId: user.id, email, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!row) throw Errors.validation("请先获取验证码");
    if (row.expiresAt.getTime() < Date.now()) {
      throw Errors.validation("验证码已过期，请重新获取");
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      throw Errors.validation("验证码错误次数过多，请重新获取");
    }
    if (row.codeHash !== hashCode(code)) {
      await this.prisma.emailVerification.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
      });
      throw Errors.validation("验证码不正确");
    }

    // 再次确认没被别的账号占用（并发场景）
    const taken = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
        emailVerifiedAt: { not: null },
        deletedAt: null,
        NOT: { id: user.id },
      },
      select: { id: true },
    });
    if (taken) throw Errors.conflict("该邮箱已被其他账号绑定");

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerification.update({
        where: { id: row.id },
        data: { consumedAt: new Date() },
      });
      await tx.user.update({
        where: { id: user.id },
        data: {
          email,
          emailVerifiedAt: new Date(),
          emailNotifyEnabled: true,
        },
      });
    });
    return { ok: true, email, notifyEnabled: true };
  }

  /** 关闭邮件通知（邮箱保留，方便以后再开）。 */
  async disable(user: AuthUser) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailNotifyEnabled: false },
    });
    return { ok: true, notifyEnabled: false };
  }
}

/** 验证码哈希（加盐，避免彩虹表）。 */
function hashCode(code: string): string {
  const salt = process.env.CSRF_SECRET || process.env.JWT_SECRET || "dev";
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

/** 站点地址（邮件里的跳转链接）。 */
export function siteUrl(): string {
  return (process.env.PUBLIC_SITE_URL ?? "https://dt.ty2c.com").replace(/\/+$/, "");
}
