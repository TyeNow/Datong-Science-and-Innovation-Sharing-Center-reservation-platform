/**
 * V2.6 · 走查回归：写请求缺 body 时不应 500（框架层归一化）
 *
 * 背景（实际线上 500）：
 * Express 5 的 `express.json()` 只在请求带 `Content-Type: application/json`
 * 时才解析请求体；不带 Content-Type 时 `req.body` 保持 **undefined**
 * （Express 4 时代是空对象）。Nest 的 `@Body()` 把 undefined 透传给 service，
 * service 里一句 `body.is_pinned` 就抛 TypeError，全局过滤器兜成 500。
 *
 * 受影响的是所有用裸对象接请求体的接口（`@Body() body: Record<string, unknown>`）。
 * 带 DTO 类的接口不受影响：全局 ValidationPipe 认出 DTO 后缺字段直接 400。
 *
 * 这里用真实 Express 应用 + 真实 HTTP 请求验证：
 *  1. 不带 Content-Type 的写请求，req.body 归一化成空对象而不是 undefined；
 *  2. 已经是对象的请求体原样放行（不被破坏）；
 *  3. 归一化后 service 侧的字段读取不再抛 TypeError。
 */
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { BodyNormalizerMiddleware } from '../../src/common/middleware/body-normalizer.middleware';

describe('请求体归一化中间件（无 body 写请求不再 500）', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    // 与生产一致：先挂 body parser，再挂归一化中间件
    app.use(express.json());
    app.use(new BodyNormalizerMiddleware().use.bind(new BodyNormalizerMiddleware()));

    app.post('/echo', (req, res) => {
      // 模拟 service 层的写法：直接读 body 的字段
      res.json({ ok: true, pinned: req.body.is_pinned, title: req.body.title });
    });

    // 回显 query 与 body 的字符串，用于验证 NUL 字节已在入口被剥离
    app.get('/reflect', (req, res) => {
      res.json({ keyword: req.query.keyword, nested: (req.query.nested as string) ?? null });
    });
    app.post('/reflect', (req, res) => {
      res.json({ title: req.body.title, tags: req.body.tags });
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('不带 Content-Type 的写请求：body 归一化为空对象而不是 undefined', async () => {
    const res = await fetch(`${base}/echo`, { method: 'POST' });
    const body = (await res.json()) as { ok: boolean; pinned: unknown; title: unknown };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    // 关键断言：字段读取拿到 undefined，而不是抛 TypeError
    expect(body.pinned).toBeUndefined();
    expect(body.title).toBeUndefined();
  });

  it('带 JSON 的写请求：原有请求体不被中间件破坏', async () => {
    const res = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_pinned: true, title: 'V26QA 走查' }),
    });
    const body = (await res.json()) as { pinned: unknown; title: unknown };

    expect(res.status).toBe(200);
    expect(body.pinned).toBe(true);
    expect(body.title).toBe('V26QA 走查');
  });

  it('Content-Type 为 JSON 但 body 为空串：归一化为空对象', async () => {
    const res = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '',
    });
    const body = (await res.json()) as { ok: boolean };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
  });

  it('query 字符串中的 NUL 字节被剥离（避免 PostgreSQL 22021）', async () => {
    const res = await fetch(`${base}/reflect?keyword=abc%00def`);
    const body = (await res.json()) as { keyword: string };

    expect(res.status).toBe(200);
    expect(body.keyword).toBe('abcdef');
    expect(body.keyword).not.toContain('\u0000');
  });

  it('body 字符串/数组中的 NUL 字节被递归剥离', async () => {
    const res = await fetch(`${base}/reflect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'ab\u0000cd', tags: ['x\u0000y', 'clean'] }),
    });
    const body = (await res.json()) as { title: string; tags: string[] };

    expect(res.status).toBe(200);
    expect(body.title).toBe('abcd');
    expect(body.tags).toEqual(['xy', 'clean']);
  });
});
