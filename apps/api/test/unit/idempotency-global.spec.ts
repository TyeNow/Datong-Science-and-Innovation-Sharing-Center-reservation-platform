/**
 * V2.4 · 接口幂等键全链路化 契约 + 行为测试（灵感 #127-4）
 *
 * 锁住两件事：
 *  A. 装配正确：拦截器是 ResponseInterceptor 的内层、CORS 放行请求头、
 *     V1 四个自带幂等的服务被排除、前端统一注入且 FormData 跳过；
 *  B. 状态机正确：首次领取 → 成功缓存 → 同键重放；不同内容/不同路由拒绝；
 *     并发返回 processing；业务失败释放键；超时僵尸键可重新认领；
 *     大响应不入库、流水表有过期清理。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { GlobalIdempotencyService, GLOBAL_KEY_PREFIX } from '../../src/common/idempotency/global-idempotency.service';
import type { PrismaService } from '../../src/common/prisma/prisma.service';

const API_ROOT = join(__dirname, '..', '..');
const WEB_ROOT = join(API_ROOT, '..', 'web');
const readApi = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');
const readWeb = (...p: string[]) => readFileSync(join(WEB_ROOT, ...p), 'utf8');

const service = readApi('src', 'common', 'idempotency', 'global-idempotency.service.ts');
const interceptor = readApi('src', 'common', 'interceptors', 'idempotency.interceptor.ts');
const appModule = readApi('src', 'app.module.ts');
const main = readApi('src', 'main.ts');
const migration = readApi('prisma', 'migrations', '0040_idempotency_cleanup_idx', 'migration.sql');
const http = readWeb('src', 'lib', 'http.ts');
const keyUtil = readWeb('src', 'lib', 'idempotency.ts');

describe('全局幂等 · 装配与契约', () => {
  it('拦截器注册在 ResponseInterceptor 之后（内层缓存原始返回值，避免被包装两次）', () => {
    const a = appModule.indexOf('useClass: ResponseInterceptor');
    const b = appModule.indexOf('useClass: IdempotencyInterceptor');
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });

  it('PrismaService 由全局模块提供，拦截器依赖已注册', () => {
    expect(appModule).toContain('GlobalIdempotencyService,');
  });

  it('CORS 放行 Idempotency-Key', () => {
    expect(main).toContain('"Idempotency-Key"');
  });

  it('不带头或没登录一律放行，不破坏现有客户端', () => {
    expect(interceptor).toContain('if (!rawKey || !KEY_RE.test(rawKey) || !userId) return next.handle()');
  });

  it('V1 四个自带幂等的创建接口被排除', () => {
    expect(interceptor).toContain('POST /api/v1/reservations');
    expect(interceptor).toContain('POST /api/v1/experiment-requests');
    expect(interceptor).toContain('POST /api/v1/enrollments');
    expect(interceptor).toContain('POST /api/v1/courses');
  });

  it('body 带 client_token 时跳过，避免双重领取', () => {
    expect(interceptor).toContain('"client_token" in body');
  });

  it('响应头标记重放，便于线上验收区分首次与重放', () => {
    expect(interceptor).toContain("res.setHeader(\"Idempotent-Replayed\", \"true\")");
  });

  it('V2.4.35 重放标记进响应信封 body（CDN 会剥掉自定义响应头）', () => {
    expect(interceptor).toContain('meta: { replayed: true }');
    expect(interceptor).toContain('code: 0, data: cached ?? {}, message: ""');
  });

  it('重放只加信封层 meta，不改 data（业务结果与首次一致）', () => {
    // 缓存的 handler 原始返回值原样放进 data，不额外包装、不改写字段
    expect(interceptor).toContain('const cached = acquired.body');
    expect(interceptor).toContain('data: cached ?? {}');
    expect(interceptor).not.toContain('data: { ...cached');
  });

  it('业务成功才 complete，业务失败 release 掉 processing 键', () => {
    expect(interceptor).toContain('this.idem.complete(userId, key');
    expect(interceptor).toContain('this.idem.release(userId, key)');
    expect(interceptor).toContain('mergeMap(() => throwError(() => err))');
  });

  it('前端给写请求统一注入幂等键，FormData 跳过', () => {
    expect(http).toContain('headers.set(IDEMPOTENCY_HEADER');
    expect(http).toContain('!(init.body instanceof FormData)');
  });

  it('前端 10 秒窗口内复用同一个 key（防双击，而不只是防网络重发）', () => {
    expect(keyUtil).toContain('IDEM_WINDOW_MS = 10_000');
    expect(keyUtil).toContain('now - prev.ts < windowMs');
    expect(keyUtil).toContain('sessionStorage');
  });

  it('流水表有 created_at 索引与过期清理', () => {
    expect(migration).toContain('idempotency_keys_created_idx');
    expect(service).toContain('RETENTION_HOURS');
    expect(service).toContain('maybeCleanup');
  });

  it('全局键带 g: 前缀，与 V1 的 client_token 隔离命名空间', () => {
    expect(service).toContain('GLOBAL_KEY_PREFIX = "g:"');
  });
});

// ---------------------------------------------------------------------------
// 行为测试：内存版 Prisma，跑真实状态机，不连数据库
// ---------------------------------------------------------------------------
type Row = {
  userId: string;
  clientToken: string;
  endpoint: string;
  requestHash: string;
  state: 'processing' | 'completed';
  statusCode?: number | null;
  responseJson?: unknown;
  createdAt: Date;
  updatedAt: Date;
};

class FakePrisma {
  rows = new Map<string, Row>();
  private k = (u: string, t: string) => `${u}|${t}`;

  idempotencyKey = {
    updateMany: async (args: any) => {
      let count = 0;
      for (const r of this.rows.values()) {
        const w = args.where;
        if (w.userId && r.userId !== w.userId) continue;
        if (w.clientToken && r.clientToken !== w.clientToken) continue;
        if (w.state && r.state !== w.state) continue;
        if (w.updatedAt?.lt && !(r.updatedAt < w.updatedAt.lt)) continue;
        Object.assign(r, args.data);
        count += 1;
      }
      return { count };
    },
    create: async (args: any) => {
      const d = args.data;
      const k = this.k(d.userId, d.clientToken);
      if (this.rows.has(k)) throw new Error('unique constraint violated');
      const row: Row = {
        ...d,
        statusCode: null,
        responseJson: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.rows.set(k, row);
      return row;
    },
    findUnique: async (args: any) => {
      const w = args.where.userId_clientToken;
      return this.rows.get(this.k(w.userId, w.clientToken)) ?? null;
    },
    update: async (args: any) => {
      const w = args.where.userId_clientToken;
      const row = this.rows.get(this.k(w.userId, w.clientToken));
      if (!row) throw new Error('record not found');
      Object.assign(row, args.data);
      return row;
    },
    deleteMany: async (args: any) => {
      let count = 0;
      const w = args.where;
      for (const [k, r] of this.rows) {
        if (w.userId && r.userId !== w.userId) continue;
        if (w.clientToken && r.clientToken !== w.clientToken) continue;
        if (w.state && r.state !== w.state) continue;
        if (w.createdAt?.lt && !(r.createdAt < w.createdAt.lt)) continue;
        this.rows.delete(k);
        count += 1;
      }
      return { count };
    },
  };
}

const USER = '11111111-1111-4111-8111-111111111111';
const PATH = '/api/v1/v2-ext/suite/sessions/abc/checkin';
const KEY = 'idem-key-0001';
const BODY = { checkin_token: 'ABC', checkin_note: '弱网补传' };

function make(): { svc: GlobalIdempotencyService; db: FakePrisma } {
  const db = new FakePrisma();
  return { svc: new GlobalIdempotencyService(db as unknown as PrismaService), db };
}

describe('全局幂等 · 状态机行为', () => {
  it('首次领取是 fresh，键带 g: 前缀且 state=processing', async () => {
    const { svc, db } = make();
    const r = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    expect(r.kind).toBe('fresh');
    expect((r as { key: string }).key).toBe(`${GLOBAL_KEY_PREFIX}${KEY}`);
    expect([...db.rows.values()][0].state).toBe('processing');
  });

  it('成功 complete 后同键同内容重放首次响应，且只存一行', async () => {
    const { svc, db } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.complete(USER, (r1 as { key: string }).key, 201, { ok: true, images: ['k1'] });
    const r2 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    expect(r2.kind).toBe('replay');
    expect((r2 as { statusCode: number }).statusCode).toBe(201);
    expect((r2 as { body: unknown }).body).toEqual({ ok: true, images: ['k1'] });
    expect(db.rows.size).toBe(1);
  });

  it('同键但请求体不同 → 40913，不允许拿旧键发新内容', async () => {
    const { svc } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.complete(USER, (r1 as { key: string }).key, 200, { ok: true });
    await expect(svc.acquire(USER, KEY, 'POST', PATH, { ...BODY, checkin_note: '改过了' }))
      .rejects.toMatchObject({ code: 40913 });
  });

  it('同键但路由不同 → 40913', async () => {
    const { svc } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.complete(USER, (r1 as { key: string }).key, 200, { ok: true });
    await expect(svc.acquire(USER, KEY, 'POST', '/api/v1/v2-ext/suite/sessions/abc/complete', BODY))
      .rejects.toMatchObject({ code: 40913 });
  });

  it('另一个请求并发进来时 → 40914，不会双写', async () => {
    const { svc } = make();
    await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await expect(svc.acquire(USER, KEY, 'POST', PATH, BODY))
      .rejects.toMatchObject({ code: 40914 });
  });

  it('业务失败 release 后可以立刻重试（不会被僵尸 processing 锁死）', async () => {
    const { svc, db } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.release(USER, (r1 as { key: string }).key);
    expect(db.rows.size).toBe(0);
    const r2 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    expect(r2.kind).toBe('fresh');
  });

  it('release 不会误删已 completed 的响应', async () => {
    const { svc, db } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.complete(USER, (r1 as { key: string }).key, 200, { ok: true });
    await svc.release(USER, (r1 as { key: string }).key);
    expect(db.rows.size).toBe(1);
    expect((await svc.acquire(USER, KEY, 'POST', PATH, BODY)).kind).toBe('replay');
  });

  it('超时僵尸键可被重新认领（api 崩溃后不留死锁）', async () => {
    const { svc, db } = make();
    await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    const row = [...db.rows.values()][0];
    row.updatedAt = new Date(Date.now() - 60_000);
    const r = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    expect(r.kind).toBe('fresh');
    expect(row.updatedAt.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it('响应超过 64KB 不入库并释放键，宁可不重放也不塞巨型对象', async () => {
    const { svc, db } = make();
    const r1 = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    await svc.complete(USER, (r1 as { key: string }).key, 200, { blob: 'x'.repeat(70 * 1024) });
    expect(db.rows.size).toBe(0);
    expect((await svc.acquire(USER, KEY, 'POST', PATH, BODY)).kind).toBe('fresh');
  });

  it('不同用户使用同一个 key 互不干扰', async () => {
    const { svc, db } = make();
    const other = '22222222-2222-4222-8222-222222222222';
    const a = await svc.acquire(USER, KEY, 'POST', PATH, BODY);
    const b = await svc.acquire(other, KEY, 'POST', PATH, BODY);
    expect(a.kind).toBe('fresh');
    expect(b.kind).toBe('fresh');
    expect(db.rows.size).toBe(2);
  });
});
