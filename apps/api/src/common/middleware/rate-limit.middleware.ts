import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NextFunction, Request, Response } from 'express';
import {
  MemoryRateLimiter,
  SharedRateLimiter,
  authCredentialKey,
  globalAuthIpLimiter,
  globalAuthLimiter,
  type HitResult,
} from '../utils/rate-limit';
import { rawPath } from './request-path';

/**
 * V2.4 · 全局限流（防 DDoS 第一道闸）；改为共享计数 + 按主体分桶。
 *
 * 分桶维度（这里修掉的是两个真实的线上误伤）：
 *  1. 旧版一律按客户端 IP 分桶。生产是 OpenResty → web nginx → api 两级反代，
 *     而 TRUST_PROXY 未开启，api 看到的是上一跳容器 IP —— 等于全校师生共用
 *     一个 300 次/分钟的读额度，一个班同时打开工作台就互相 429。
 *     单纯打开 TRUST_PROXY 也不安全：OpenResty 是「追加」XFF 而不是覆盖，
 *     客户端自带一个伪造的 X-Forwarded-For 就能排到第一段绕过限流。
 *     所以带有效 JWT 的请求按验签通过的 sub 分桶，未登录才退回 IP 维度。
 *  2. 登录类请求天然没有 JWT，只按 IP 分桶同样是全校共用一个桶，
 *     且阈值只有 10 次/10 分钟 —— 历史上验收脚本反复要重启 api 清零就是它。
 *     现在改成按「凭据哈希」分桶：不同账号互不挤占，同一账号仍挡定向爆破。
 *     但拆掉 IP 桶会顺带拆掉唯一挡撞库（同 IP 试很多账号）的闸，所以再叠
 *     一道按 IP 的短窗总量闸；无凭据的请求（如微信一次性 code）只走这道闸。
 *
 * 边界与取舍：
 * - 计数落在 PostgreSQL 的 rate_limit_counters 表，多副本共享、重启不清零；
 *   数据库不可用或超过 200ms 时自动降级到进程内存，保证这道闸不会消失。
 * - 按主体分桶后，总请求量 = 单主体额度 × 在线人数，理论上仍能压垮服务。
 *   所以再加一道进程内存的总量熔断（单副本语义，不做精确计费）。
 * - 凭据只以 SHA-256 前 16 位落库，不把账号明文写进限流表。
 */

/**
 * 单副本每分钟的总量熔断上限（V2.4.35 起可配）。
 *
 * 6000 是 V2.4 压测里的「配置拐点」，不是硬件瓶颈：200 人 62 秒压测时
 * 先撞到的是这道闸而不是 CPU / 连接池。它是 MemoryRateLimiter，每副本
 * 独立计数，所以 N 副本的实际全局容量约等于 N × 该值 —— 扩容时按副本数
 * 折算，别把它当成全局配额。留成环境变量是为了调整时不必重新构建镜像。
 */
function totalGateLimit(): number {
  const raw = Number(process.env.RATE_TOTAL_PER_MIN);
  return Number.isFinite(raw) && raw >= 100 ? Math.floor(raw) : 6000;
}

/** 路由族：同一族的接口共享一个额度，避免路径变体绕过限流。 */
function routeFamily(path: string): string {
  // 只取前两段，且把 UUID 段归一化，防止用不同 ID 绕开计数
  const parts = path.split('/').filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (out.length >= 2) break;
    const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p);
    out.push(uuidLike ? ':id' : p);
  }
  return out.join('/') || '/';
}

/** 判断请求是否来自受信任的反向代理。 */
function trustedProxy(_req: Request): boolean {
  const cfg = process.env.TRUST_PROXY;
  if (!cfg) return false;
  return cfg === '1' || cfg.toLowerCase() === 'true';
}

function clientIp(req: Request): string {
  if (trustedProxy(req)) {
    const xff = req.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff[0] : xff;
    const first = String(raw ?? '').split(',')[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/** 写操作比读操作危险得多，额度单独设。 */
function isWrite(method: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
}

/**
 * 从登录/注册请求体里挑一个稳定的身份线索。只用于分桶，不做任何鉴权判断。
 * 微信 code 是一次性的，故意不列入：否则每个请求一个新桶，等于不限流。
 */
function credentialHint(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') return '';
  for (const field of ['principal', 'name', 'phone', 'student_name', 'username']) {
    const value = body[field];
    if (typeof value === 'string' && value.trim()) return `${field}:${value.trim().toLowerCase()}`;
  }
  return '';
}

type GateResult = HitResult & { limit: number };

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  /** 读：单用户/单 IP 每分钟 300 次 */
  private readonly readLimiter = new SharedRateLimiter('global-read', 60 * 1000, 300);
  /** 写：单用户/单 IP 每分钟 60 次 */
  private readonly writeLimiter = new SharedRateLimiter('global-write', 60 * 1000, 60);
  /** 总量熔断：单副本每分钟 RATE_TOTAL_PER_MIN 次（默认 6000），按副本数折算。 */
  private readonly totalGate = new MemoryRateLimiter(60 * 1000, totalGateLimit());

  /** JwtService 可选：单测直接 new 时不注入，自动退回 IP 分桶。 */
  constructor(private readonly jwt?: JwtService) {}

  /**
   * 只认验签通过的 JWT 里的 sub。伪造 token 验签失败，仍按 IP 计，
   * 而且这类请求会在后面的 JwtAuthGuard 被拒，换 sub 也刷不出业务数据。
   */
  private async bucketIdentity(req: Request, ip: string): Promise<string> {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ') || !this.jwt) return `ip:${ip}`;
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: string }>(header.slice(7));
      return payload.sub ? `u:${payload.sub}` : `ip:${ip}`;
    } catch {
      return `ip:${ip}`;
    }
  }

  /** 登录类请求的两道闸：按凭据分桶 + 按 IP 的总量闸，取更紧的那个放行。 */
  private async checkAuth(req: Request, ip: string): Promise<GateResult> {
    const hint = credentialHint(req);
    // 两道闸互不依赖：并发打，别让两次 DB 往返串行叠加到登录延迟上。
    // 无稳定凭据（例如微信一次性 code）时跳过凭据闸，否则全校会挤在同一个小桶里。
    const ipHit = globalAuthIpLimiter.hit(`auth:ip:${ip}`);
    const credHit = hint
      ? // key 不带路径族：AuthService 登录成功后要用同一个 key 清桶。
        globalAuthLimiter.hit(authCredentialKey(hint))
      : null;
    const [ipGate, perCred] = await Promise.all([ipHit, credHit]);
    if (!perCred) return { ...ipGate, limit: globalAuthIpLimiter.max };
    if (!perCred.allowed) return { ...perCred, limit: globalAuthLimiter.max };
    if (!ipGate.allowed) return { ...ipGate, limit: globalAuthIpLimiter.max };
    return {
      allowed: true,
      remaining: Math.min(perCred.remaining, ipGate.remaining),
      retryAfterSec: Math.max(perCred.retryAfterSec, ipGate.retryAfterSec),
      limit: globalAuthLimiter.max,
    };
  }

  private applyResult(res: Response, result: GateResult): void {
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        code: 42901,
        data: { retry_after: result.retryAfterSec },
        message: '请求过于频繁，请稍后再试',
      });
    }
  }

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    // 用 rawPath（originalUrl）而不是 req.path：后者在 Nest 中间件里已被剥离前缀，
    // 会导致公开接口豁免与登录接口识别全部失效。详见 request-path.ts。
    const path = rawPath(req);
    // 公开接口（首页、公开概览、公开首页数据）不参与限流：
    // 它们是学校门户的入口，被限会直接影响校内访问。
    if (path.startsWith('/api/v1/public') || path === '/api/v1/health') {
      next();
      return;
    }

    const total = this.totalGate.hit('all');
    if (!total.allowed) {
      res.setHeader('Retry-After', String(total.retryAfterSec));
      res.status(429).json({
        code: 42901,
        data: { retry_after: total.retryAfterSec },
        message: '当前访问量过大，请稍后再试',
      });
      return;
    }

    const ip = clientIp(req);
    const family = routeFamily(path);
    const write = isWrite(req.method);
    const isAuth = /\/auth\/(login|register|wx\/login)$/.test(path);

    if (isAuth) {
      const result = await this.checkAuth(req, ip);
      this.applyResult(res, result);
      if (!result.allowed) return;
      next();
      return;
    }

    const identity = await this.bucketIdentity(req, ip);
    const limiter = write ? this.writeLimiter : this.readLimiter;
    const key = `${write ? 'w' : 'r'}:${identity}:${family}`;
    const result = await limiter.hit(key);
    this.applyResult(res, { ...result, limit: limiter.max });
    if (result.allowed) next();
  }
}
