/**
 * V2.4 · 写请求幂等键（灵感 #127-4）
 *
 * 后端全局拦截器只认 Idempotency-Key 请求头；这里负责给每个写请求自动注入，
 * 让 V2/V2.4 那几十个原本没有幂等的写接口一次性全覆盖，业务代码一处都不用改。
 *
 * 关键不是「每次随机一个新 key」——那样只能防网络层重发，防不住现场手抖
 * 双击（两次请求两个 key，后端照样写两条）。这里按
 * 「method + path + 规范化 body」算签名，10 秒窗口内复用同一个 key，
 * 双击 / 弱网重发 / 补传队列重试都会命中后端的重放缓存。
 * 10 秒后换成新 key，用户确实想再提交一次相同内容时不会被永久挡住。
 *
 * 映射放 sessionStorage（关掉标签页自然清空），并顺手清掉过期项，
 * 不让它变成又一张无限增长的本地流水。
 */

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEM_WINDOW_MS = 10_000;
export const IDEM_STORE_KEY = 'datong.v24.idem.map';

export interface IdemStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStore(): IdemStore | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function newKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* 非安全上下文下 crypto.randomUUID 可能不可用 */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 请求体规范化：字符串直接用，其余尽力序列化，序列化不了也不该让请求失败。 */
export function idemSignature(method: string, path: string, body: unknown): string {
  let payload: string;
  if (typeof body === 'string') payload = body;
  else if (body === undefined || body === null) payload = 'null';
  else {
    try {
      payload = JSON.stringify(body);
    } catch {
      payload = String(body);
    }
  }
  return `${method.toUpperCase()} ${path}\n${payload}`;
}

export function idempotencyKeyFor(
  method: string,
  path: string,
  body: unknown,
  opts: {
    now?: number;
    store?: IdemStore | null;
    random?: () => string;
    windowMs?: number;
  } = {},
): string {
  const now = opts.now ?? Date.now();
  const windowMs = opts.windowMs ?? IDEM_WINDOW_MS;
  const store = opts.store === undefined ? defaultStore() : opts.store;
  const random = opts.random ?? newKey;
  const sig = idemSignature(method, path, body);

  let map: Record<string, { key: string; ts: number }> = {};
  try {
    map = JSON.parse(store?.getItem(IDEM_STORE_KEY) || '{}') || {};
  } catch {
    map = {};
  }
  const prev = map[sig];
  if (prev && typeof prev.key === 'string' && now - prev.ts < windowMs) {
    return prev.key;
  }
  const key = random();
  map[sig] = { key, ts: now };
  for (const k of Object.keys(map)) {
    if (!map[k] || now - map[k].ts > windowMs) delete map[k];
  }
  try {
    store?.setItem(IDEM_STORE_KEY, JSON.stringify(map));
  } catch {
    /* 隐私模式 / 配额满时退化为「每次一个新 key」，不影响请求本身 */
  }
  return key;
}
