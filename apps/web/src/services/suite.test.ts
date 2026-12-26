import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 回归守卫：写操作的 method / body 绝不能被拼进 URL 查询串。
 *
 * 历史缺陷：`fq()` / `cq()` 用 `qs(query)` 拼查询串，把 `{ method, body }`
 * 当成查询参数传了进去，于是
 *   GET /api/v1/v2-ext/consent/public/<token>/sign?method=POST&body=...
 * 服务端收到的是 GET，返回 404 / 405，前端表现为「点了没反应」。
 * 失败档案（#4）与授权（#5）都中过这个招。
 *
 * 这里做行为级断言：直接看最终发出的 fetch 请求是什么方法、什么 URL。
 */
interface Captured {
  url: string;
  method: string;
  body: unknown;
}

const captured: Captured[] = [];

beforeEach(() => {
  captured.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    let body: unknown = init?.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        /* 原样保留 */
      }
    }
    captured.push({ url, method: (init?.method ?? 'GET').toUpperCase(), body });
    return {
      ok: true,
      status: 200,
      json: async () => ({ code: 0, message: 'ok', data: { id: 'x', status: 'signed' } }),
    } as unknown as Response;
  });
  // 写操作会先取 CSRF Token（多一次 /auth/csrf 请求），
  // 断言时按业务路径过滤，这条请求不参与判定。
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('授权模块写操作请求', () => {
  it('家长签署发的是 POST，body 在请求体里而不是 URL 上', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.sign('tok-123', { signed_by: '李审义', agreed_items: ['school_display'] });
    const req = captured.find((c) => c.url.includes('/consent/public/tok-123/sign'));
    expect(req).toBeDefined();
    expect(req?.method).toBe('POST');
    expect(req?.url).not.toContain('method=');
    expect(req?.url).not.toContain('body=');
    expect(req?.body).toMatchObject({ signed_by: '李审义' });
  });

  it('家长撤回发的是 POST', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.revokeByToken('tok-123', { reason: '家长撤回' });
    const req = captured.find((c) => c.url.includes('/consent/public/tok-123/revoke'));
    expect(req?.method).toBe('POST');
    expect(req?.url).not.toContain('method=');
  });

  it('登记授权发的是 POST', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.create({ student_id: 's1', scope: 'school' });
    const req = captured.find((c) => c.url.includes('/consent/records'));
    expect(req?.method).toBe('POST');
    expect(req?.url).not.toContain('method=');
    expect(req?.body).toMatchObject({ student_id: 's1' });
  });

  it('核验 / 驳回 / 撤回发的是 PATCH', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.verify('c1');
    await consentApi.reject('c1', { reason: 'x' });
    await consentApi.revoke('c1', { reason: 'x' });
    for (const path of [
      '/consent/records/c1/verify',
      '/consent/records/c1/reject',
      '/consent/records/c1/revoke',
    ]) {
      const req = captured.find((c) => c.url.includes(path));
      expect(req?.method).toBe('PATCH');
      expect(req?.url).not.toContain('method=');
    }
  });

  it('批量核验与到期扫描发的是 POST', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.batchVerify({ ids: ['c1'] });
    await consentApi.scanExpiry();
    const batch = captured.find((c) => c.url.includes('/consent/batch-verify'));
    const scan = captured.find((c) => c.url.includes('/consent/scan-expiry'));
    expect(batch?.method).toBe('POST');
    expect(scan?.method).toBe('POST');
    expect(batch?.url).not.toContain('method=');
  });

  it('只读接口保持 GET', async () => {
    const { consentApi } = await import('./suite');
    await consentApi.records({ limit: 10 });
    await consentApi.overview();
    await consentApi.queue();
    await consentApi.publicView('tok-123');
    for (const req of captured) {
      expect(req.method).toBe('GET');
      expect(req.url).not.toContain('method=');
    }
  });
});

describe('失败档案模块写操作请求', () => {
  it('新建 / 编辑 / 删除发的是 POST / PATCH / DELETE', async () => {
    const { failureArchiveApi } = await import('./suite');
    await failureArchiveApi.create({ project_id: 'p1', symptom: 'x' });
    await failureArchiveApi.update('f1', { status: 'resolved' });
    await failureArchiveApi.remove('f1');
    const create = captured.find((c) => c.url.includes('/failure-archive') && c.method === 'POST');
    const update = captured.find((c) => c.url.includes('/failure-archive/f1') && c.method === 'PATCH');
    const remove = captured.find((c) => c.url.includes('/failure-archive/f1') && c.method === 'DELETE');
    expect(create?.url).not.toContain('method=');
    expect(update?.url).not.toContain('method=');
    expect(remove?.url).not.toContain('method=');
    expect(create?.body).toMatchObject({ project_id: 'p1' });
  });
});
