import { mailSecretProblems } from "./mail";

/**
 * V2.0 正式版 · 生产密钥强校验
 *
 * 现状问题：主站的 JWT_SECRET 有一句 `|| "dev-only-change-me"` 兜底。
 * 本地开发没问题，但一旦这个兜底漏进生产，所有人拿同一个公开字符串就能伪造
 * 任意用户的令牌——这是最危险的一类配置事故，因为它不会报错，只会"正常跑着"。
 *
 * 这里在应用启动的第一时间做硬校验：
 * - 生产环境缺少关键密钥 → 直接启动失败（fail fast），而不是带着弱密钥上线；
 * - 生产环境用了弱默认值 → 同样启动失败；
 * - 非生产环境保留开发默认值，方便本地起服务。
 */
const DEV_DEFAULTS: Record<string, string> = {
  JWT_SECRET: "dev-only-change-me",
  CSRF_SECRET: "csrf-dev-secret",
  RESOURCE_HUB_SECRET: "resource-hub-dev-secret-change-me",
};

/** 这些密钥在生产环境必须存在且足够强。 */
const REQUIRED_IN_PROD = ["JWT_SECRET", "CSRF_SECRET"] as const;

function isWeak(value: string): boolean {
  const v = value.trim();
  if (v.length < 24) return true;
  if (/^(dev|test|changeme|password|secret|123456)/i.test(v)) return true;
  // 全小写 / 全数字的串也算弱
  if (!/[a-z]/.test(v) || !/[A-Z0-9]/.test(v)) return true;
  return false;
}

/**
 * 启动时调用。生产环境不满足要求就抛错终止启动。
 * 返回是否处于生产模式，供日志与中间件判断。
 */
export function assertProductionSecrets(): boolean {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) return false;

  const problems: string[] = [];
  for (const name of REQUIRED_IN_PROD) {
    const value = (process.env[name] ?? "").trim();
    if (!value) {
      problems.push(`${name} 未配置`);
      continue;
    }
    if (DEV_DEFAULTS[name] && value === DEV_DEFAULTS[name]) {
      problems.push(`${name} 仍是开发默认值`);
      continue;
    }
    if (isWeak(value)) {
      problems.push(`${name} 强度不足（至少 24 位，需混合大小写与数字）`);
    }
  }

  // 资源站共享密钥如果主站要用，也一并校验
  const shared = (process.env.RESOURCE_HUB_SECRET ?? "").trim();
  if (shared && DEV_DEFAULTS.RESOURCE_HUB_SECRET === shared) {
    problems.push('RESOURCE_HUB_SECRET 仍是开发默认值');
  }

  // 邮件通道：如果配了 SMTP，就必须把密码配对。
  // 半配置状态（配了主机名却没密码）比完全不配更糟——邮件会静默发不出去，
  // 管理员还以为通知已经送达。这里直接拦下启动。
  const mailIssues = mailSecretProblems();
  problems.push(...mailIssues);

  if (problems.length > 0) {
    throw new Error(
      `生产环境密钥校验未通过，已拒绝启动：\n- ${problems.join('\n- ')}\n` +
        '请在部署环境变量中设置强随机密钥后重启。',
    );
  }
  return true;
}

/** 供其他模块读取 CSRF 密钥，避免各处散落读取环境变量。 */
export function csrfSecret(): string {
  return process.env.CSRF_SECRET || process.env.JWT_SECRET || "dev-only-change-me";
}
