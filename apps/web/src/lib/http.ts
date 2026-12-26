import type { ApiErrorBody, ApiResponse } from '../types/api';
import { clearSession, getKioskSession, getToken } from '../stores/session';
import { IDEMPOTENCY_HEADER, idempotencyKeyFor } from './idempotency';

export class ApiError extends Error {
  readonly code: number;
  readonly httpStatus: number;
  readonly body?: ApiErrorBody;

  constructor(message: string, code: number, httpStatus: number, body?: ApiErrorBody) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.body = body;
  }
}

/** 请求超过这个毫秒数就主动放弃，避免后端卡住时页面永远转圈。 */
export const REQUEST_TIMEOUT_MS = 20_000;

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function networkFailMessage(): string {
  return '当前无法连接校园网';
}

/** 写操作才需要 CSRF Token。 */
function isWriteMethod(method?: string): boolean {
  const m = (method ?? 'GET').toUpperCase();
  return m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
}

/**
 * 取 CSRF Token：Cookie 里有就直接用，没有就向服务端要一个。
 *
 * 服务端会同时把 Token 写进 csrftoken Cookie（SameSite=Lax）与响应体，
 * 两者一致才算通过。Token 由会话密钥签名，攻击者无法伪造。
 */
let csrfPromise: Promise<string> | null = null;

async function ensureCsrfToken(): Promise<string> {
  const fromCookie = readCookie('csrftoken');
  if (fromCookie) return fromCookie;
  // 并发写操作时只去服务端要一次，避免同时发一串请求
  if (!csrfPromise) {
    csrfPromise = fetch('/api/v1/auth/csrf', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: { csrf_token?: string } } | null) => json?.data?.csrf_token ?? '')
      .catch(() => '')
      .finally(() => {
        csrfPromise = null;
      });
  }
  const token = await csrfPromise;
  return token || readCookie('csrftoken');
}

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const raw = document.cookie;
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) {
      const v = trimmed.slice(eq + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return '';
}

/**
 * 合并调用方 signal 与全局超时：任一方触发都会中止 fetch。
 * 用 AbortSignal.any 时做降级，兼容较老的浏览器内核。
 */
function withTimeout(outer?: AbortSignal | null): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  const onOuterAbort = () => controller.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason);
    else outer.addEventListener('abort', onOuterAbort, { once: true });
  }
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
      // 页面级 signal 是长生命周期的：不摘掉监听器，每发一个请求就多挂一个，
      // 请求完成后还可能在将来被误触发 abort。
      if (outer) outer.removeEventListener('abort', onOuterAbort);
    },
  };
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { raw?: boolean } = {},
): Promise<T> {
  if (isOffline()) {
    throw new ApiError(networkFailMessage(), 0, 0);
  }
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const kiosk = getKioskSession();
  if (kiosk && !headers.has('X-Kiosk-Session')) {
    headers.set('X-Kiosk-Session', kiosk);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  // CSRF 双提交：写操作必须带上服务端签发的 Token（与 csrftoken Cookie 一致）。
  if (isWriteMethod(init.method) && !headers.has('X-CSRF-Token')) {
    const csrf = await ensureCsrfToken();
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }
  // V2.4 全局幂等键：写请求统一注入，10 秒内相同请求复用同一个 key。
  // FormData（文件上传）无法稳定序列化请求体，跳过——上传类接口由各自的
  // 业务标记防重（例如现场照片上传成功后会回写 key，不会重复上传）。
  // 调用方显式传了 Idempotency-Key 时以调用方为准。
  if (
    isWriteMethod(init.method) &&
    !headers.has(IDEMPOTENCY_HEADER) &&
    !(init.body instanceof FormData)
  ) {
    headers.set(IDEMPOTENCY_HEADER, idempotencyKeyFor(init.method ?? 'POST', path, init.body));
  }
  const { signal, clear } = withTimeout(init.signal);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers, signal, cache: 'no-store' });
  } catch (e) {
    if (signal.aborted) {
      const reason = signal.reason as { name?: string } | undefined;
      if (reason?.name === 'TimeoutError' || (e as { name?: string })?.name === 'TimeoutError') {
        throw new ApiError('请求超时，请稍后重试', 0, 0);
      }
      // 调用方主动取消（例如切换筛选），不应弹错误提示，交由上层静默忽略。
      throw e;
    }
    throw new ApiError(networkFailMessage(), 0, 0);
  } finally {
    clear();
  }
  if (init.raw) {
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as ApiErrorBody | null;
      throw toApiError(res.status, json);
    }
    return res as unknown as T;
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | ApiErrorBody | null;
  if (!json || typeof json !== 'object' || !('code' in json)) {
    throw new ApiError('响应无法解析', 50000, res.status);
  }
  if (!res.ok || json.code !== 0) {
    throw toApiError(res.status, json as ApiErrorBody);
  }
  return (json as ApiResponse<T>).data;
}

function toApiError(httpStatus: number, json?: ApiErrorBody | null): ApiError {
  const code = json?.code ?? httpStatus;
  if (httpStatus === 401 || code === 40101) {
    clearSession();
  }
  // 首次登录未改密时所有业务接口都 40301，直接说清原因，别让人以为是权限配错。
  if (code === 40301 && json?.data?.reason === 'MUST_CHANGE_PASSWORD') {
    return new ApiError('请先修改初始密码后再使用', code, httpStatus, json);
  }
  const message = mapErrorMessage(code, json?.message ?? '请求失败');
  return new ApiError(message, code, httpStatus, json ?? undefined);
}

export function mapErrorMessage(code: number, fallback: string): string {
  switch (code) {
    case 40001:
      return fallback || '请求不合法';
    case 40101:
      return '登录已失效，请重新登录';
    case 40301:
      return '没有权限执行该操作，请重新登录或联系实验员';
    case 40401:
      return '记录不存在';
    case 40909:
      return '该时段已占用';
    case 40910:
      return '名额已满';
    case 40911:
      return '已经报名或候补，请勿重复提交';
    case 40912:
      return fallback || '当前状态不允许该操作';
    case 40913:
      return '同一提交令牌已用于不同内容，请刷新后重试';
    case 40914:
      return '相同请求正在处理中';
    case 40915:
      return '房间编码已存在';
    case 42901:
      // 42901 同时用于「导入/导出限流」与「全局请求限流」：
      // 后端会带各自的 message，优先展示它，避免普通列表被限流时误报「导出过于频繁」。
      return fallback || '请求过于频繁，请稍后再试';
    case 42902:
      return '尝试过多，请稍后';
    // 维护模式：后端会把管理员写的公告文案带在 message 里，
    // 优先用它，别把「系统正在维护」这个事实抹掉。
    case 50302:
      return fallback || '系统正在维护，请稍后再试';
    default:
      return fallback;
  }
}

export function fieldError(err: unknown, field: string): string | undefined {
  if (!(err instanceof ApiError)) return undefined;
  if (err.code === 40915 && field === 'room_code') return '房间编码已存在';
  const fields = err.body?.data?.fields;
  if (fields?.includes(field)) return err.message;
  return undefined;
}
