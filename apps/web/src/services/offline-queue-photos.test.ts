import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/http';

/**
 * 行为级守卫：补传签到时「先照片、后签到」的顺序不能被改回去。
 *
 * 后端签到是覆盖 checkin_images，签完到就不能再补照片；如果哪天有人把
 * collectPhotoKeys 挪到签到之后，照片会静默丢失，而界面看起来一切正常。
 */

const mocks = vi.hoisted(() => ({ collect: vi.fn(), del: vi.fn() }));

vi.mock('./offline-photos', () => ({
  collectPhotoKeys: mocks.collect,
  deletePhotos: mocks.del,
  clearPhotos: vi.fn(),
  photoStats: vi.fn(async () => ({ count: 0, bytes: 0 })),
  putPhoto: vi.fn(),
  photoQuotaDecision: vi.fn(),
}));

const KEY = 'datong.v22.offline.v1';
const store = new Map<string, string>();
const calls: { url: string; body: unknown }[] = [];
let checkinShouldFail = false;

beforeEach(() => {
  store.clear();
  calls.length = 0;
  checkinShouldFail = false;
  mocks.collect.mockReset();
  mocks.del.mockReset();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('CustomEvent', class {
    constructor(public type: string, public options?: unknown) {}
  });
  vi.stubGlobal('window', {
    dispatchEvent: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    let body: unknown = init?.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { /* 原样保留 */ }
    }
    if (url.includes('/auth/csrf')) {
      return { ok: true, status: 200, json: async () => ({ code: 0, data: { csrf_token: 'tok' } }) } as unknown as Response;
    }
    calls.push({ url, body });
    return {
      ok: true, status: 200,
      json: async () => checkinShouldFail
        ? { code: 40001, message: '签到码不正确' }
        : { code: 0, data: { ok: true } },
    } as unknown as Response;
  });
});

afterEach(() => vi.unstubAllGlobals());

function seedCheckin() {
  store.set(KEY, JSON.stringify([{
    id: 'q1',
    kind: 'checkin',
    label: '现场签到 · ABC…',
    path: '/v2-ext/suite/sessions/s1/checkin',
    session_id: 's1',
    body: { checkin_token: 'ABC', checkin_note: '到场 6 人', checkin_images: ['old'], offline_merged: true },
    created_at: new Date().toISOString(),
  }]));
}

describe('弱网补传 · 照片与签到的顺序', () => {
  it('先传照片拿 key，合并进签到 body，成功后才删本地照片', async () => {
    mocks.collect.mockResolvedValue({ keys: ['k1', 'k2'], ids: ['p1', 'p2'], failed: [] });
    seedCheckin();
    const { flushOfflineQueue } = await import('./offline-queue');
    const r = await flushOfflineQueue();

    expect(mocks.collect).toHaveBeenCalledWith('s1');
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      checkin_token: 'ABC',
      checkin_images: ['old', 'k1', 'k2'],
    });
    expect(mocks.del).toHaveBeenCalledWith(['p1', 'p2']);
    expect(r.sent).toBe(1);
    expect(store.get(KEY)).toBe('[]');
  });

  it('照片去重：已有 key 与新 key 不重复提交', async () => {
    mocks.collect.mockResolvedValue({ keys: ['old', 'k1'], ids: ['p1'], failed: [] });
    seedCheckin();
    const { flushOfflineQueue } = await import('./offline-queue');
    await flushOfflineQueue();
    expect((calls[0].body as { checkin_images: string[] }).checkin_images).toEqual(['old', 'k1']);
  });

  it('照片还没传上去就断网：签到留在队列里，一条请求都不发', async () => {
    mocks.collect.mockRejectedValue(new ApiError('当前无法连接校园网', 0, 0));
    seedCheckin();
    const { flushOfflineQueue } = await import('./offline-queue');
    const r = await flushOfflineQueue();

    expect(calls).toHaveLength(0);
    expect(r.remaining).toBe(1);
    expect(store.get(KEY)).toContain('q1');
    expect(mocks.del).not.toHaveBeenCalled();
  });

  it('签到业务失败时保留本地照片，重试可复用已回写的 key', async () => {
    checkinShouldFail = true;
    mocks.collect.mockResolvedValue({ keys: ['k1'], ids: ['p1'], failed: [] });
    seedCheckin();
    const { flushOfflineQueue } = await import('./offline-queue');
    const r = await flushOfflineQueue();

    expect(r.failed).toBe(1);
    expect(mocks.del).not.toHaveBeenCalled();
    expect(store.get(KEY)).toBe('[]'); // 签到条目出队，不再无限重试
  });
});
