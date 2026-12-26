/**
 * V2.0 正式版 · 中间件路径解析回归测试
 *
 * 这组测试对应一次线上事故：
 * NestJS 11 用 `consumer.apply(X).forRoutes('*')` 注册的中间件，
 * req.path 不包含完整路径（曾导致 CSRF 登录被 403 误拦、令牌无法签发）。
 *
 * 这里用真实 Express 应用 + 真实 HTTP 请求验证：
 *  1. rawPath() 拿到的是含全局前缀的完整路径；
 *  2. CSRF 中间件能正常签发令牌；
 *  3. 登录接口不再被 CSRF 误拦；
 *  4. 限流中间件能识别出公开接口与登录接口（走不同额度桶）。
 */
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { AppError } from '../../src/common/errors/app-error';
import { CsrfMiddleware } from '../../src/common/middleware/csrf.middleware';
import { RateLimitMiddleware } from '../../src/common/middleware/rate-limit.middleware';
import { SecurityHeadersMiddleware } from '../../src/common/middleware/security-headers.middleware';
import { rawPath, bizPath } from '../../src/common/middleware/request-path';

describe('中间件路径解析（线上事故回归）', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    // 与生产一致的中间件顺序
    app.use(new SecurityHeadersMiddleware().use.bind(new SecurityHeadersMiddleware()));
    app.use(new RateLimitMiddleware().use.bind(new RateLimitMiddleware()));
    app.use(new CsrfMiddleware().use.bind(new CsrfMiddleware()));

    // 生产环境由 HttpExceptionFilter 兜底；纯 Express 下 next(AppError)
    // 会走默认错误处理变成 500，这里补一个等价的最小实现，保证断言口径一致。
    app.use((
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof AppError) {
        res.status(err.httpStatus).json({
          code: err.code,
          data: err.data,
          message: err.message,
        });
        return;
      }
      res.status(500).json({ code: 50001, data: {}, message: '服务器内部错误' });
    });

    app.get('/api/v1/auth/csrf', (_req, res) => {
      // 真实实现里 CsrfMiddleware 自己会拦截这个路径；这里兜底返回
      res.json({ code: 0, data: { csrf_token: 'fallback' } });
    });
    app.post('/api/v1/auth/login', (req, res) => {
      res.json({ code: 0, data: { ok: true, received: req.body } });
    });
    app.get('/api/v1/public/overview', (_req, res) => {
      res.json({ code: 0, data: {} });
    });
    app.get('/api/v1/labs', (_req, res) => {
      res.json({ code: 0, data: { items: [] } });
    });
    app.post('/api/v1/labs', (_req, res) => {
      res.json({ code: 0, data: { items: [] } });
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as AddressInfo;
    base = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rawPath 拿到含全局前缀的完整路径（而不是 req.path）', () => {
    const fake = {
      originalUrl: '/api/v1/v2-ext/projects/abc?x=1',
      url: '/api/v1/v2-ext/projects/abc?x=1',
      path: '/abc',
      baseUrl: '/api/v1/v2-ext/projects',
    } as never;
    expect(rawPath(fake)).toBe('/api/v1/v2-ext/projects/abc');
    expect(bizPath(fake)).toBe('/v2-ext/projects/abc');
  });

  it('GET /auth/csrf 能签发令牌并下发 SameSite=Lax Cookie', async () => {
    const res = await fetch(`${base}/api/v1/auth/csrf`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { csrf_token: string } };
    expect(body.data.csrf_token).toBeTruthy();
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('csrftoken=');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('POST /auth/login 不再被 CSRF 误拦（登录豁免生效）', async () => {
    const res = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ principal: 'admin', password: 'LIang19728200' }),
    });
    expect(res.status).toBe(200);
  });

  it('浏览器写操作缺 CSRF Token 时被拒（403）', async () => {
    const res = await fetch(`${base}/api/v1/labs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(res.status).toBe(403);
  });

  it('浏览器写操作带双提交 Token 时放行', async () => {
    const csrfRes = await fetch(`${base}/api/v1/auth/csrf`);
    const body = (await csrfRes.json()) as { data: { csrf_token: string } };
    const token = body.data.csrf_token;
    const cookie = (csrfRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    const res = await fetch(`${base}/api/v1/labs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-CSRF-Token': token,
      },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(res.status).toBe(200);
  });

  it('公开接口不参与限流（无 X-RateLimit 头）', async () => {
    const res = await fetch(`${base}/api/v1/public/overview`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-ratelimit-limit')).toBeNull();
  });

  it('登录接口走更严的额度桶（10/10min）', async () => {
    const res = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ principal: 'a', password: 'bbbbbb' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-ratelimit-limit')).toBe('10');
  });

  it('普通读接口走 300/min 额度桶', async () => {
    const res = await fetch(`${base}/api/v1/labs`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-ratelimit-limit')).toBe('300');
  });
});
