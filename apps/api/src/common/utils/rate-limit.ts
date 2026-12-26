import { Logger } from "@nestjs/common";
import { createHash } from "crypto";
import { Prisma } from "../../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";

/**
 * V2.4 · 限流计数共享存储（灵感 #127-1）
 *
 * 之前所有 limiter 都是进程内存 Map：容器一重启计数全清零，扩容到多副本后
 * 每个副本各算各的，攻击者换副本就能把额度翻几倍。现在统一走 PostgreSQL
 * 的一张原子计数表，重启不丢、多副本共享。
 *
 * 三条硬约束：
 *  1. 一条 SQL 完成「读 + 判断窗口 + 加一」，不能先 SELECT 再 UPDATE（会有竞态）；
 *  2. 数据库不可用 / 超时时**不能把防护一起丢掉**，降级回进程内存继续挡；
 *  3. 降级日志要节流，DB 挂掉的那一分钟里不能每个请求刷一行日志。
 */
export type HitResult = {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
};

type Bucket = { count: number; resetAt: number };

/** 进程内存实现：既是 DB 不可用时的兜底，也是单测里无需数据库的实现。 */
export class MemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    public readonly windowMs: number,
    public readonly max: number,
  ) {}

  hit(key: string): HitResult {
    const now = Date.now();
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSec: Math.ceil(this.windowMs / 1000), remaining: this.max - 1 };
    }
    current.count += 1;
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return {
      allowed: current.count <= this.max,
      retryAfterSec,
      remaining: Math.max(0, this.max - current.count),
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

/** 由 PrismaService 在 onModuleInit 里注入；测试环境不注入，自动走内存兜底。 */
let sharedDb: PrismaService | null = null;
const logger = new Logger("SharedRateLimiter");

export function attachRateLimitDb(client: PrismaService): void {
  sharedDb = client;
}

export function rateLimitDbAttached(): boolean {
  return sharedDb !== null;
}

/** 应用关闭 / 单测清理时断开，避免继续持有已关闭的连接。 */
export function detachRateLimitDb(): void {
  sharedDb = null;
}

/** 共享计数最长等 200ms：DB 慢的时候宁可降级，也不能把每个请求都拖住。 */
const DB_TIMEOUT_MS = 200;
/** 每次 hit 有 1% 概率顺手清一遍过期行，避免表里堆满历史计数。 */
const CLEANUP_CHANCE = 0.01;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("rate-limit db timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class SharedRateLimiter {
  private readonly fallback: MemoryRateLimiter;
  private lastWarnAt = 0;

  constructor(
    public readonly scope: string,
    public readonly windowMs: number,
    public readonly max: number,
  ) {
    this.fallback = new MemoryRateLimiter(windowMs, max);
  }

  async hit(key: string): Promise<HitResult> {
    const db = sharedDb;
    if (!db) return this.fallback.hit(key);
    try {
      const windowSec = this.windowMs / 1000;
      const rows = await withTimeout(
        db.$queryRaw<{ hits: number; retry_after: number }[]>(Prisma.sql`
          INSERT INTO rate_limit_counters (scope, bucket_key, window_start, hits, expires_at)
          VALUES (${this.scope}, ${key}, now(), 1, now() + make_interval(secs => ${windowSec}::double precision))
          ON CONFLICT (scope, bucket_key) DO UPDATE SET
            hits = CASE
              WHEN rate_limit_counters.window_start + make_interval(secs => ${windowSec}::double precision) <= now()
                THEN 1
              ELSE rate_limit_counters.hits + 1 END,
            window_start = CASE
              WHEN rate_limit_counters.window_start + make_interval(secs => ${windowSec}::double precision) <= now()
                THEN now()
              ELSE rate_limit_counters.window_start END,
            expires_at = now() + make_interval(secs => ${windowSec}::double precision)
          RETURNING hits,
            GREATEST(1, CEIL(EXTRACT(EPOCH FROM (
              window_start + make_interval(secs => ${windowSec}::double precision) - now()
            ))))::int AS retry_after
        `),
        DB_TIMEOUT_MS,
      );
      const count = Number(rows[0]?.hits ?? 1);
      const retryAfterSec = Math.max(1, Number(rows[0]?.retry_after ?? Math.ceil(windowSec)));
      if (Math.random() < CLEANUP_CHANCE) void this.cleanup(db);
      return {
        allowed: count <= this.max,
        retryAfterSec,
        remaining: Math.max(0, this.max - count),
      };
    } catch (e) {
      this.warnDegraded(e);
      // 降级时内存计数是「这一进程这一段时间的」近似值，但总比完全不限流强。
      return this.fallback.hit(key);
    }
  }

  async reset(key: string): Promise<void> {
    this.fallback.reset(key);
    const db = sharedDb;
    if (!db) return;
    try {
      await withTimeout(
        db.$executeRaw(Prisma.sql`
          DELETE FROM rate_limit_counters WHERE scope = ${this.scope} AND bucket_key = ${key}
        `),
        DB_TIMEOUT_MS,
      );
    } catch (e) {
      this.warnDegraded(e);
    }
  }

  private async cleanup(db: PrismaService): Promise<void> {
    try {
      await db.$executeRaw(Prisma.sql`
        DELETE FROM rate_limit_counters WHERE expires_at < now() - interval '1 hour'
      `);
    } catch {
      // 清理失败不影响本次判定，下一轮概率触发再试
    }
  }

  private warnDegraded(e: unknown): void {
    const now = Date.now();
    if (now - this.lastWarnAt < 60_000) return;
    this.lastWarnAt = now;
    const reason = e instanceof Error ? e.message : String(e);
    logger.warn(`scope=${this.scope} 共享计数不可用，已降级为进程内存：${reason}`);
  }
}

export const loginLimiter = new SharedRateLimiter("login", 10 * 60 * 1000, 5);
/** 跨 IP 的账号维度闸：同一账号无论从哪台机器来，失败次数都累计。 */
export const accountLoginLimiter = new SharedRateLimiter("account-login", 30 * 60 * 1000, 12);
export const registrationLimiter = new SharedRateLimiter("register", 10 * 60 * 1000, 10);
export const importExportLimiter = new SharedRateLimiter("import-export", 60 * 60 * 1000, 10);
/**
 * V2.2（I 组）· 注册状态查询限流：同 IP 每分钟 5 次。
 * 另在 service 里按「IP + 姓名」再记一份，换 IP 查同一个人同样会被限住。
 */
export const registrationStatusLimiter = new SharedRateLimiter("register-status", 60 * 1000, 5);

/**
 * V2.4 · 登录类凭据桶：由限流中间件与 AuthService 共用。
 *
 * 中间件按凭据累计「失败尝试」，AuthService 在**登录成功后**清掉同一个桶。
 * 少了这次 reset 会出事：正常用户反复登录（以及全量回归脚本反复登录管理员）
 * 会被自己的限流闸挡在门外，而这恰恰是旧版靠「重启 api 清零」掩盖的问题。
 * 只写哈希、不写账号明文；微信一次性 code 不参与，避免每个请求一个新桶。
 */
export function authCredentialKey(hint: string): string {
  const digest = createHash("sha256").update(hint).digest("hex").slice(0, 16);
  return `auth:cred:${digest}`;
}

/** 登录类两道闸，单独导出以便 AuthService 成功后 reset 凭据桶。 */
export const globalAuthLimiter = new SharedRateLimiter("global-auth", 10 * 60 * 1000, 10);
/** 按 IP 的短窗总量闸：挡「同 IP 试很多账号」的撞库，窗口短、阈值宽，不误伤全校。 */
export const globalAuthIpLimiter = new SharedRateLimiter("global-auth-ip", 60 * 1000, 120);
