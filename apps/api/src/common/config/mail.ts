/**
 * V2.1 · 邮件通道配置
 *
 * 全部走环境变量，不进数据库——SMTP 密码是典型的「配一次就基本不改」的东西，
 * 放环境变量比放数据库更安全（数据库被拖库时邮件密码不会一起丢）。
 *
 * 关键取舍：
 * - 未配置 SMTP_HOST 时整个通道**静默降级**为"不发信"，而不是抛错把业务卡住。
 *   通知是锦上添花，主流程绝不能因为邮件服务挂了而失败。
 * - 生产环境如果配了 SMTP 但密码是弱默认值，启动时直接拒绝（fail fast）。
 */

export interface MailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
  fromName: string;
  /** 每小时最多发多少封，防止配置错误时把学校邮箱打爆 */
  hourlyLimit: number;
}

const DEV_DEFAULTS: Record<string, string> = {
  SMTP_PASSWORD: "smtp-dev-password",
};

/** 读取当前邮件配置；未启用时返回 null。 */
export function mailConfig(): MailConfig | null {
  const host = (process.env.SMTP_HOST ?? "").trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT ?? 465);
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === "1" || process.env.SMTP_SECURE.toLowerCase() === "true"
    : port === 465;
  const user = (process.env.SMTP_USER ?? "").trim();
  const password = process.env.SMTP_PASSWORD ?? "";
  const from = (process.env.SMTP_FROM ?? user).trim();
  const fromName = (process.env.SMTP_FROM_NAME ?? "成都二十中科创中心").trim();
  const hourlyLimit = Number(process.env.SMTP_HOURLY_LIMIT ?? 200);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 465,
    secure,
    user,
    password,
    from,
    fromName,
    hourlyLimit: Number.isFinite(hourlyLimit) && hourlyLimit > 0 ? hourlyLimit : 200,
  };
}

/** 邮件通道是否已启用（对外暴露用，避免前端拿到"已启用"却发不出去）。 */
export function mailEnabled(): boolean {
  return mailConfig() !== null;
}

/**
 * 生产环境邮件密钥强校验。返回问题列表，空列表表示通过。
 * 只在「配了 SMTP」时才要求密码强度——没配就整条通道不启用，不该拦启动。
 */
export function mailSecretProblems(): string[] {
  const problems: string[] = [];
  const cfg = mailConfig();
  if (!cfg) return problems;
  if (!cfg.password) {
    problems.push("SMTP_PASSWORD 未配置");
    return problems;
  }
  if (process.env.NODE_ENV !== "production") return problems;
  if (DEV_DEFAULTS.SMTP_PASSWORD === cfg.password) {
    problems.push("SMTP_PASSWORD 仍是开发默认值");
    return problems;
  }
  if (cfg.password.length < 12) {
    problems.push("SMTP_PASSWORD 强度不足（至少 12 位）");
  }
  if (!cfg.from) {
    problems.push("SMTP_FROM 未配置");
  }
  return problems;
}

/** 校验邮箱格式。刻意保守：只认最朴素的形态，避免正则太宽松被绕过。 */
export function isValidEmail(email: string): boolean {
  const e = email.trim();
  if (e.length < 6 || e.length > 160) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  if (e.includes("..")) return false;
  if (e.startsWith(".") || e.includes(".@")) return false;
  return true;
}
