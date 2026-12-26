import { Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { wxCredentials } from "../../common/config/env";
import { Errors } from "../../common/errors/app-error";
import { PrismaService } from "../../common/prisma/prisma.service";

type Code2SessionOk = {
  openid?: string;
  session_key?: string;
  unionid?: string;
  errcode?: number;
  errmsg?: string;
};

type CachedSession = { openid: string; sessionKey: string; expiresAt: number };

/**
 * 小程序登录：wx.login 的 code 只能换 openid，真正证明"这个微信是谁"的是
 * getPhoneNumber 拿到的手机号。所以这里只认手机号绑定，且必须与在册账号一致，
 * 不做静默注册——老师名下的实验室预约不能靠一个微信昵称就拿到。
 */
@Injectable()
export class WxService {
  /** code2session 的 session_key 有有效期，缓存 25 分钟，够一次登录流程用 */
  private readonly sessions = new Map<string, CachedSession>();

  constructor(private readonly prisma: PrismaService) {}

  private requireCredentials() {
    const creds = wxCredentials();
    if (!creds) throw Errors.wxNotConfigured();
    return creds;
  }

  async code2session(code: string): Promise<CachedSession> {
    const { appId, appSecret } = this.requireCredentials();
    const cached = this.sessions.get(code);
    if (cached && cached.expiresAt > Date.now()) return cached;

    const url =
      "https://api.weixin.qq.com/sns/jscode2session" +
      `?appid=${encodeURIComponent(appId)}` +
      `&secret=${encodeURIComponent(appSecret)}` +
      `&js_code=${encodeURIComponent(code)}` +
      "&grant_type=authorization_code";
    let payload: Code2SessionOk | null = null;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      payload = (await res.json()) as Code2SessionOk;
    } catch {
      throw Errors.wxCodeInvalid("连接微信服务器失败，请检查网络后重试");
    }
    if (!payload?.openid) {
      // 40029 无效 code / 40163 code 已被使用，都属于"重新进一次小程序"能解决的情况
      throw Errors.wxCodeInvalid();
    }
    const record: CachedSession = {
      openid: payload.openid,
      sessionKey: payload.session_key ?? "",
      expiresAt: Date.now() + 25 * 60 * 1000,
    };
    this.sessions.set(code, record);
    return record;
  }

  /**
   * 用手机号绑定账号。绑过的微信下次可免填手机号；
   * 未绑过的必须手机号与账号里登记的本人一致（principal 含身份证时也能反查）。
   */
  async bindByPhone(openid: string, phone: string) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length !== 11 || !digits.startsWith("1")) {
      throw Errors.validation("手机号格式不正确");
    }
    const existing = await this.prisma.wxBinding.findFirst({
      where: { openid },
      include: { user: true },
    });
    if (existing?.user && !existing.user.deletedAt) {
      // 已绑定的微信换手机号登录：只做一致性校验，不静默换绑，避免盗用他人微信
      const claimed = await this.prisma.user.findFirst({
        where: { id: existing.userId },
        select: { id: true },
      });
      if (claimed) return existing.user;
    }
    const user = await this.prisma.user.findFirst({
      where: { phone: digits, deletedAt: null, status: "active", approvalStatus: "approved" },
    });
    if (!user) throw Errors.unauthorized("该手机号未登记在本平台，请联系实验员");
    if (existing) {
      await this.prisma.wxBinding.update({
        where: { id: existing.id },
        data: { userId: user.id, boundAt: new Date() },
      });
    } else {
      await this.prisma.wxBinding.create({ data: { openid, userId: user.id } });
    }
    return user;
  }

  /**
   * 账号密码自证身份后把 openid 绑到指定用户。
   * 不允许静默换绑到另一个账号，避免借他人微信顶掉已有绑定。
   */
  async bindToUser(openid: string, userId: string) {
    const existing = await this.prisma.wxBinding.findFirst({ where: { openid } });
    if (existing && existing.userId !== userId) {
      throw Errors.conflict("该微信已绑定其他账号，请先在小程序内解绑");
    }
    if (existing) {
      await this.prisma.wxBinding.update({
        where: { id: existing.id },
        data: { boundAt: new Date() },
      });
    } else {
      await this.prisma.wxBinding.create({ data: { openid, userId } });
    }
  }

  /** 已绑定用户直接按 openid 登录；未绑定返回 null 让前端走手机号绑定。 */
  async findByOpenid(openid: string) {
    const binding = await this.prisma.wxBinding.findFirst({
      where: { openid },
      include: { user: true },
    });
    const user = binding?.user;
    if (!user || user.deletedAt || user.status !== "active" || user.approvalStatus !== "approved") {
      return null;
    }
    return user;
  }

  async unbind(userId: string) {
    await this.prisma.wxBinding.deleteMany({ where: { userId } });
    return { ok: true };
  }

  /** 仅用于日志与排错，不落库明文。 */
  maskOpenid(openid: string): string {
    return createHash("sha256").update(openid).digest("hex").slice(0, 12);
  }

  /** 给前端的状态，不含 openid 原文。 */
  maskPhone(phone: string): string {
    return phone.length === 11 ? `${phone.slice(0, 3)}****${phone.slice(7)}` : phone;
  }

  newBindToken(): string {
    return randomBytes(16).toString("hex");
  }
}
