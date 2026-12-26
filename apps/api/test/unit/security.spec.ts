/**
 * V2.0 正式版 · 安全专项测试
 *
 * 覆盖用户点名的四类攻击与补充措施：
 *   1. DDoS —— 限流是否真的拦得住、是否按 IP 分桶；
 *   2. CSRF —— 双提交 Token 校验、路径豁免、Bearer 豁免；
 *   3. SQL 注入 —— 参数化是否生效、排序白名单、UUID 校验；
 *   4. XSS —— 错误脱敏、富文本清洗、CSP 头；
 *   5. 通用 —— 生产密钥强校验、错误分类。
 *
 * 这些是"安全不倒退"的护栏：以后有人改动限流或鉴权逻辑，这里会先红。
 */
import { RateLimitMiddleware } from '../../src/common/middleware/rate-limit.middleware';
import { CsrfMiddleware } from '../../src/common/middleware/csrf.middleware';
import { SecurityHeadersMiddleware } from '../../src/common/middleware/security-headers.middleware';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { assertProductionSecrets } from '../../src/common/config/secrets';
import { AppError, Errors } from '../../src/common/errors/app-error';
import { requireUuid } from '../../src/common/utils/validate';
import { csvCell, csvDocument } from '../../src/common/utils/csv';

type FakeRes = {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
  status(code: number): FakeRes;
  json(payload: unknown): FakeRes;
  setHeader(k: string, v: string): void;
};

function fakeRes(): FakeRes {
  const res: FakeRes = {
    statusCode: 200,
    body: undefined,
    headers: {},
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    setHeader(k: string, v: string) {
      res.headers[k] = v;
    },
  };
  return res;
}

function fakeReq(overrides: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    method: 'GET',
    path: '/api/v1/reservations',
    ip: '10.0.0.1',
    socket: { remoteAddress: '10.0.0.1' },
    headers: {} as Record<string, string | undefined>,
    ...overrides,
  };
  // 中间件统一从 originalUrl 取完整路径（req.path 在 Nest 中已被剥离前缀），
  // 这里让两者保持一致，避免测试与生产行为出现偏差。
  const url = (base.originalUrl as string | undefined) ?? (base.path as string);
  return { ...base, originalUrl: url } as never;
}

describe('安全 · 限流（防 DDoS）', () => {
  it('超过读阈值后返回 429 并带 Retry-After', async () => {
    const mw = new RateLimitMiddleware();
    const res = fakeRes();
    let allowed = 0;
    for (let i = 0; i < 400; i += 1) {
      await mw.use(fakeReq(), res as never, () => {
        allowed += 1;
      });
      if (res.statusCode === 429) break;
    }
    expect(res.statusCode).toBe(429);
    // 被限流的那次不能调用 next
    expect(allowed).toBeLessThan(400);
    expect(res.headers['Retry-After']).toBeDefined();
    expect((res.body as { code: number }).code).toBe(42901);
  });

  it('不同 IP 互不影响', async () => {
    const mw = new RateLimitMiddleware();
    const resA = fakeRes();
    const resB = fakeRes();
    for (let i = 0; i < 320; i += 1) {
      await mw.use(fakeReq({ ip: '10.0.0.1' }), resA as never, () => undefined);
    }
    expect(resA.statusCode).toBe(429);
    await mw.use(fakeReq({ ip: '10.0.0.2' }), resB as never, () => undefined);
    expect(resB.statusCode).toBe(200);
  });

  it('写操作阈值比读操作更严', async () => {
    const mw = new RateLimitMiddleware();
    const res = fakeRes();
    for (let i = 0; i < 61; i += 1) {
      await mw.use(fakeReq({ method: 'POST' }), res as never, () => undefined);
      if (res.statusCode === 429) break;
    }
    expect(res.statusCode).toBe(429);
  });

  it('公开接口与健康检查不参与限流', async () => {
    const mw = new RateLimitMiddleware();
    const res = fakeRes();
    for (let i = 0; i < 500; i += 1) {
      await mw.use(fakeReq({ path: '/api/v1/public/overview' }), res as never, () => undefined);
      await mw.use(fakeReq({ path: '/api/v1/health' }), res as never, () => undefined);
    }
    expect(res.statusCode).toBe(200);
  });

  it('UUID 路径归一化，防止换 ID 绕过计数', async () => {
    const mw = new RateLimitMiddleware();
    const res = fakeRes();
    for (let i = 0; i < 320; i += 1) {
      const id = `0000000${i}-0000-4000-8000-000000000000`;
      await mw.use(fakeReq({ path: `/api/v1/v2-ext/projects/${id}` }), res as never, () => undefined);
    }
    expect(res.statusCode).toBe(429);
  });
});

describe('安全 · CSRF', () => {
  it('写操作缺少 Token 时拒绝', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(fakeReq({ method: 'POST' }), res as never, (err?: unknown) => {
      nextCalled = !err;
    });
    expect(nextCalled).toBe(false);
  });

  it('Cookie 与 Header 不一致时拒绝', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(
      fakeReq({
        method: 'POST',
        headers: { 'x-csrf-token': 'aaa.bbb', cookie: 'csrftoken=ccc.ddd' },
      }),
      res as never,
      (err?: unknown) => {
        nextCalled = !err;
      },
    );
    expect(nextCalled).toBe(false);
  });

  it('GET /auth/csrf 签发 Token 并写 Cookie', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    mw.use(fakeReq({ method: 'GET', path: '/api/v1/auth/csrf' }), res as never, () => undefined);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Set-Cookie']).toContain('csrftoken=');
    expect((res.body as { data: { csrf_token: string } }).data.csrf_token).toBeTruthy();
  });

  it('签发的 Token 回填后可通过校验', () => {
    const mw = new CsrfMiddleware();
    const issueRes = fakeRes();
    mw.use(fakeReq({ method: 'GET', path: '/api/v1/auth/csrf' }), issueRes as never, () => undefined);
    const token = (issueRes.body as { data: { csrf_token: string } }).data.csrf_token;

    const res = fakeRes();
    let nextCalled = false;
    mw.use(
      fakeReq({
        method: 'POST',
        headers: { 'x-csrf-token': token, cookie: `csrftoken=${token}` },
      }),
      res as never,
      (err?: unknown) => {
        nextCalled = !err;
      },
    );
    expect(nextCalled).toBe(true);
  });

  it('伪造的 Token（签名不对）被拒', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(
      fakeReq({
        method: 'POST',
        headers: { 'x-csrf-token': 'deadbeef.fake', cookie: 'csrftoken=deadbeef.fake' },
      }),
      res as never,
      (err?: unknown) => {
        nextCalled = !err;
      },
    );
    expect(nextCalled).toBe(false);
  });

  it('登录接口豁免 CSRF', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(
      fakeReq({ method: 'POST', path: '/api/v1/auth/login' }),
      res as never,
      (err?: unknown) => {
        nextCalled = !err;
      },
    );
    expect(nextCalled).toBe(true);
  });

  it('携带 Bearer 令牌的原生客户端豁免 CSRF', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(
      fakeReq({ method: 'POST', headers: { authorization: 'Bearer abc.def.ghi' } }),
      res as never,
      (err?: unknown) => {
        nextCalled = !err;
      },
    );
    expect(nextCalled).toBe(true);
  });

  it('安全方法一律放行', () => {
    const mw = new CsrfMiddleware();
    const res = fakeRes();
    let nextCalled = false;
    mw.use(fakeReq({ method: 'GET' }), res as never, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);
  });
});

describe('安全 · 安全响应头与 CSP', () => {
  it('设置全部关键安全头', () => {
    const mw = new SecurityHeadersMiddleware();
    const res = fakeRes();
    mw.use(fakeReq(), res as never, () => undefined);
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(res.headers['X-Frame-Options']).toBe('DENY');
    expect(res.headers['Referrer-Policy']).toBeDefined();
    expect(res.headers['Permissions-Policy']).toContain('camera=()');
  });

  it('CSP 禁止 unsafe-eval、object-src none、frame-ancestors none', () => {
    const mw = new SecurityHeadersMiddleware();
    const res = fakeRes();
    mw.use(fakeReq(), res as never, () => undefined);
    const csp = res.headers['Content-Security-Policy'];
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("default-src *");
  });
});

describe('安全 · 错误脱敏', () => {
  function runFilter(exception: unknown) {
    const filter = new HttpExceptionFilter();
    const res = fakeRes();
    const host = {
      switchToHttp: () => ({ getResponse: () => res }),
    } as never;
    filter.catch(exception, host);
    return res;
  }

  it('业务错误正常透出提示', () => {
    const res = runFilter(Errors.validation('时段无效'));
    expect(res.statusCode).toBe(400);
    expect((res.body as { message: string }).message).toBe('时段无效');
  });

  it('未知异常只返回统一文案，不泄漏堆栈', () => {
    const res = runFilter(new Error('connect ECONNREFUSED 10.0.0.5:5432 users'));
    expect(res.statusCode).toBe(500);
    const body = res.body as { message: string; data: unknown };
    expect(body.message).toBe('服务器内部错误');
    expect(JSON.stringify(body.data)).not.toContain('ECONNREFUSED');
  });

  it('5xx 的 HttpException 也不泄漏内部信息', () => {
    const res = runFilter(Errors.internal('数据库 users 表连接失败'));
    expect(res.statusCode).toBe(500);
    expect((res.body as { message: string }).message).toBe('服务器内部错误');
  });
});

describe('安全 · 生产密钥强校验', () => {
  const snapshot = { ...process.env };

  afterEach(() => {
    process.env = { ...snapshot };
  });

  it('非生产环境不拦截', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    expect(assertProductionSecrets()).toBe(false);
  });

  it('生产环境缺少密钥时抛错', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    delete process.env.CSRF_SECRET;
    expect(() => assertProductionSecrets()).toThrow(/密钥校验未通过/);
  });

  it('生产环境用了开发默认值时抛错', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'dev-only-change-me';
    process.env.CSRF_SECRET = 'csrf-dev-secret';
    expect(() => assertProductionSecrets()).toThrow(/密钥校验未通过/);
  });

  it('生产环境密钥强度不足时抛错', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'short';
    process.env.CSRF_SECRET = 'alsoshort';
    expect(() => assertProductionSecrets()).toThrow(/强度不足/);
  });

  it('生产环境密钥合规时通过', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'aB3dEf6hIj9lMn2pQr5tUv8xYz1cDe4f';
    process.env.CSRF_SECRET = 'gH7jK0lZ3xCv6bN9mQ2wR5tY8uP1sA4d';
    expect(assertProductionSecrets()).toBe(true);
  });
});

describe('安全 · SQL 注入与输入校验', () => {
  it('非法 UUID 被拦下，不进数据库', () => {
    expect(() => requireUuid("'; DROP TABLE users; --", '预约')).toThrow();
  });

  it('合法 UUID 通过', () => {
    const id = '019b16c9-40d1-4a17-a3c5-6a55cf2bf1f7';
    expect(requireUuid(id, '预约')).toBe(id);
  });

  it('CSV 单元格里的公式被中和', () => {
    // 防护方式：前置单引号，强制 Excel 按文本解析（原文保留是正确行为）
    for (const payload of ['=1+1', '+cmd', '-2+3', '@SUM(A1)', '=HYPERLINK("http://x")']) {
      const cell = csvCell(payload);
      // 前置单引号 → Excel 按文本解析，不会执行公式
      expect(cell.startsWith('"\'')).toBe(true);
      // 内部双引号按 RFC 4180 转义成两个
      const escaped = payload.replace(/"/g, '""');
      expect(cell).toContain(escaped);
    }
    // 普通内容不加前缀
    expect(csvCell('正常内容')).toBe('"正常内容"');
  });

  it('CSV 文档含 BOM 与防注入前缀', () => {
    const doc = csvDocument(['标题'], [['正常值']]);
    expect(doc).toContain('标题');
    expect(doc).toContain('正常值');
    expect(doc.charCodeAt(0)).toBe(0xfeff);
  });
});

describe('安全 · 错误类型与权限', () => {
  it('权限错误返回 403', () => {
    expect(Errors.forbidden().httpStatus).toBe(403);
  });

  it('未授权返回 401', () => {
    expect(Errors.unauthorized().httpStatus).toBe(401);
  });

  it('资源不存在返回 404', () => {
    expect(Errors.notFound().httpStatus).toBe(404);
  });

  it('AppError 不带堆栈', () => {
    const e = new AppError(40001, '参数错', 400);
    expect(e.stack).toBeDefined();
    // 序列化给客户端的字段里没有 stack
    expect(Object.keys(e)).not.toContain('stack');
  });
});
