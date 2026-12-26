/**
 * V2.4 · 限流计数共享存储 契约测试（灵感 #127-1）
 *
 * 锁住八件事：
 *  1. 计数表建齐，主键是 (scope, bucket_key)，过期行有索引；
 *  2. hit 走一条原子 UPSERT，而不是「先查再改」；
 *  3. 所有 limiter 都换成 SharedRateLimiter，且调用点全部 await；
 *  4. 数据库不可用 / 超时时降级回进程内存，防护不能消失；
 *  5. 降级日志节流，不能每个请求刷一行；
 *  6. 响应头给真实的剩余额度，不再恒为 0；
 *  7. 按验签 JWT 的用户分桶，不采信可伪造的 XFF；
 *  8. 登录类按凭据哈希分桶（不再全校共用一个 IP 桶），同时保留 IP 总量闸挡撞库。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { RateLimitMiddleware } from '../../src/common/middleware/rate-limit.middleware';
import {
  MemoryRateLimiter,
  SharedRateLimiter,
  attachRateLimitDb,
  detachRateLimitDb,
  loginLimiter,
} from '../../src/common/utils/rate-limit';
import type { PrismaService } from '../../src/common/prisma/prisma.service';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');

const util = read('src', 'common', 'utils', 'rate-limit.ts');
const middleware = read('src', 'common', 'middleware', 'rate-limit.middleware.ts');
const prismaService = read('src', 'common', 'prisma', 'prisma.service.ts');
const migration = read('prisma', 'migrations', '0039_rate_limit_shared', 'migration.sql');
const auth = read('src', 'modules', 'auth', 'auth.service.ts');

describe('限流共享存储 · 数据表与原子计数', () => {
  it('计数表与索引建齐', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS rate_limit_counters');
    expect(migration).toContain('PRIMARY KEY (scope, bucket_key)');
    expect(migration).toContain('rate_limit_counters_expires_idx');
  });

  it('一条 SQL 完成窗口判定与加一，不先查再改', () => {
    expect(util).toContain('INSERT INTO rate_limit_counters');
    expect(util).toContain('ON CONFLICT (scope, bucket_key) DO UPDATE');
    expect(util).toContain('RETURNING hits');
    expect(util).toContain('make_interval');
    expect(util).not.toContain('SELECT hits FROM rate_limit_counters');
  });

  it('窗口过期时从 1 重数', () => {
    expect(util).toContain('THEN 1');
    expect(util).toContain('THEN now()');
  });
});

describe('限流共享存储 · 接入与降级', () => {
  it('PrismaService 注入并在关闭时断开', () => {
    expect(prismaService).toContain('attachRateLimitDb(this)');
    expect(prismaService).toContain('detachRateLimitDb()');
    expect(prismaService).toContain('RATE_LIMIT_RESET_ON_BOOT');
  });

  it('导出的是共享 limiter，且带 scope 隔离', () => {
    expect(loginLimiter).toBeInstanceOf(SharedRateLimiter);
    expect(loginLimiter.scope).toBe('login');
    expect(util).toContain('new SharedRateLimiter("account-login"');
    expect(util).toContain('new SharedRateLimiter("register-status"');
  });

  it('非登录的 limiter 调用仍逐个 await（没有漏网的同步 hit）', () => {
    // 漏一个 await 的后果是「拿到 Promise 对象，.allowed 恒为 undefined」，限流直接失效。
    // 注册状态这条没做并发，必须保持裸 await；登录那几条见下方「登录提速」用例。
    expect(auth).toContain('await registrationStatusLimiter.hit');
    for (const f of ['equipment.service.ts', 'exports.service.ts', 'users.service.ts', 'ai.service.ts']) {
      const dir = f === 'equipment.service.ts' ? 'equipment'
        : f === 'exports.service.ts' ? 'exports'
          : f === 'users.service.ts' ? 'users' : 'ai';
      const src = read('src', 'modules', dir, f);
      expect(src).toMatch(/await \w+Limiter\.hit\(/);
    }
  });

  it('V2.6.8 登录提速：两道 hit、三只桶 reset 都在 Promise.all 内并发', () => {
    // 登录慢的根因是限流计数多次串行 DB 往返。并发化后仍全部 await 完再判断，
    // 安全口径不变（任一闸超阈值照挡、三只桶照清），只是把往返叠在一起。
    expect(auth).toMatch(/await Promise\.all\(\[[^;]*?loginLimiter\.hit[\s\S]*?accountLoginLimiter\.hit[^;]*?\]\)/);
    expect(auth).toMatch(/await Promise\.all\(\[[^;]*?loginLimiter\.reset[\s\S]*?accountLoginLimiter\.reset[\s\S]*?globalAuthLimiter\.reset[\s\S]*?touchLogin[\s\S]*?\]\)/);
    // 中间件两道闸同样并发
    expect(middleware).toMatch(/const \[ipGate, perCred\] = await Promise\.all\(\[ipHit, credHit\]\)/);
  });

  it('DB 不可用 / 超时降级回内存，且日志节流', () => {
    expect(util).toContain('DB_TIMEOUT_MS = 200');
    expect(util).toContain('return this.fallback.hit(key)');
    expect(util).toContain('if (now - this.lastWarnAt < 60_000) return');
  });

  it('响应头给真实剩余额度', () => {
    expect(middleware).toContain("res.setHeader('X-RateLimit-Remaining', String(result.remaining))");
    expect(middleware).not.toContain("'X-RateLimit-Remaining', '0'");
  });

  it('按验签 JWT 的用户分桶，不采信可伪造的 XFF', () => {
    expect(middleware).toContain('verifyAsync');
    expect(middleware).toContain('u:${payload.sub}');
    expect(middleware).toContain('ip:${ip}');
    expect(middleware).not.toContain("clientIp(req.headers['x-forwarded-for'])");
  });

  it('有进程内总量熔断兜底，V2.4.35 起上限可按副本数配置', () => {
    expect(middleware).toContain('totalGate');
    expect(middleware).toContain('MemoryRateLimiter(60 * 1000, totalGateLimit())');
    expect(middleware).toContain('RATE_TOTAL_PER_MIN');
    expect(middleware).toContain('raw >= 100');
    expect(middleware).toContain(': 6000');
  });

  it('登录类按凭据哈希分桶，并保留按 IP 的总量闸', () => {
    expect(middleware).toContain('credentialHint');
    expect(middleware).toContain('authCredentialKey(hint)');
    expect(util).toContain('auth:cred:');
    expect(util).toContain('new SharedRateLimiter("global-auth-ip", 60 * 1000, 120)');
    // 微信 code 是一次性的，不能拿它当分桶键，否则每个请求一个新桶等于不限流
    expect(middleware).not.toMatch(/for \(const field of \[[^\]]*'code'/);
    expect(util).toContain('createHash');
  });

  it('登录成功后清掉中间件记的凭据桶（否则正常登录会自锁）', () => {
    expect(auth).toContain('globalAuthLimiter.reset(');
    expect(auth).toContain('authCredentialKey(`principal:${dto.principal.trim().toLowerCase()}`)');
    // 必须用原始请求体拼 key，与中间件一致；用规范化后的 principal 会清错桶
    expect(auth).toContain('dto.principal.trim().toLowerCase()');
    // touchLogin 也在这批并发里，不再是串行的一步
    expect(auth).toMatch(/Promise\.all\(\[[^;]*?this\.repo\.touchLogin/);
  });
});

describe('限流共享存储 · 行为', () => {
  afterEach(() => detachRateLimitDb());

  it('DB 返回未超阈值时放行并给出剩余额度', async () => {
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([{ hits: 3, retry_after: 42 }]),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    attachRateLimitDb(db as unknown as PrismaService);
    const limiter = new SharedRateLimiter('test-allowed', 60_000, 5);
    const hit = await limiter.hit('k');
    expect(hit.allowed).toBe(true);
    expect(hit.remaining).toBe(2);
    expect(hit.retryAfterSec).toBe(42);
  });

  it('DB 返回超阈值时拒绝', async () => {
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([{ hits: 6, retry_after: 17 }]),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    attachRateLimitDb(db as unknown as PrismaService);
    const limiter = new SharedRateLimiter('test-blocked', 60_000, 5);
    const hit = await limiter.hit('k');
    expect(hit.allowed).toBe(false);
    expect(hit.remaining).toBe(0);
    expect(hit.retryAfterSec).toBe(17);
  });

  it('DB 抛错时降级到内存，连续打仍会被挡住', async () => {
    const db = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('db down')),
      $executeRaw: jest.fn().mockRejectedValue(new Error('db down')),
    };
    attachRateLimitDb(db as unknown as PrismaService);
    const limiter = new SharedRateLimiter('test-fallback', 60_000, 3);
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push((await limiter.hit('k')).allowed);
    expect(results).toEqual([true, true, true, false, false]);
  });

  it('reset 会同时清掉共享表与内存兜底', async () => {
    // hit() 有 1% 概率顺手跑一次过期行清理（cleanup），那也会调 $executeRaw。
    // 不钉住 Math.random 的话，这条断言有 1% 概率把清理调用算进来而偶发失败。
    // 这里只关心 reset 自己发出的那条 DELETE，随机清理与本用例无关。
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const db = {
        $queryRaw: jest.fn().mockResolvedValue([{ hits: 1, retry_after: 60 }]),
        $executeRaw: jest.fn().mockResolvedValue(1),
      };
      attachRateLimitDb(db as unknown as PrismaService);
      const limiter = new SharedRateLimiter('test-reset', 60_000, 5);
      await limiter.hit('k');
      await limiter.reset('k');
      expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('内存实现本身仍可用（降级路径的基础）', () => {
    const limiter = new MemoryRateLimiter(60_000, 2);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
    limiter.reset('a');
    expect(limiter.hit('a').allowed).toBe(true);
  });

  /** 捕获所有写进共享表的 bucket_key：SQL 模板的 values[1] 就是 key。 */
  function captureKeys() {
    const keys: string[] = [];
    const db = {
      $queryRaw: jest.fn((q: { values?: unknown[] }) => {
        keys.push(String(q.values?.[1] ?? ''));
        return Promise.resolve([{ hits: 1, retry_after: 60 }]);
      }),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    attachRateLimitDb(db as unknown as PrismaService);
    return keys;
  }

  function authReq(body: Record<string, unknown>) {
    return {
      method: 'POST',
      originalUrl: '/api/v1/auth/login',
      path: '/',
      url: '/',
      ip: '10.0.0.9',
      socket: { remoteAddress: '10.0.0.9' },
      headers: {},
      body,
    };
  }

  const noopRes = () => ({
    setHeader: jest.fn(),
    status: jest.fn(() => ({ json: jest.fn() })),
    json: jest.fn(),
  });

  it('登录类不同账号落在不同桶，同一账号落在同一个桶', async () => {
    const keys = captureKeys();
    const mw = new RateLimitMiddleware();
    for (const p of ['甲同学', '甲同学', '乙同学']) {
      await mw.use(authReq({ principal: p, password: 'whatever' }) as never, noopRes() as never, () => undefined);
    }
    const cred = keys.filter((k) => k.startsWith('auth:cred:'));
    expect(cred.length).toBe(3);
    expect(cred[0]).toBe(cred[1]);
    expect(cred[0]).not.toBe(cred[2]);
    // 凭据桶之外仍要过一遍 IP 总量闸，否则撞库没了闸
    expect(keys.some((k) => k.startsWith('auth:ip:'))).toBe(true);
  });

  it('无稳定凭据（微信一次性 code）不落凭据桶，只走 IP 总量闸', async () => {
    const keys = captureKeys();
    const mw = new RateLimitMiddleware();
    await mw.use(authReq({ code: 'wx-one-time-code' }) as never, noopRes() as never, () => undefined);
    expect(keys.filter((k) => k.startsWith('auth:cred:'))).toEqual([]);
    expect(keys.some((k) => k.startsWith('auth:ip:'))).toBe(true);
  });
});
