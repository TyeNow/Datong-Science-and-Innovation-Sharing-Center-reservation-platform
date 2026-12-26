import type { Request } from 'express';

/**
 * V2.0 正式版 · 请求路径解析（中间件通用）
 *
 * 坑位记录（这���踩过线上事故）：
 * NestJS 11 通过 `consumer.apply(X).forRoutes('*')` 注册的中间件，
 * 运行在**路由器剥离路由前缀之后**的层级上，此时 `req.path` 只剩下
 * 挂载点之后的部分，甚至可能是 '/'。实测线上表现：
 *   - GET  /api/v1/auth/csrf  → req.path === '/'，导致 CSRF 令牌无法签发；
 *   - POST /api/v1/auth/login → req.path === '/'，导致登录被 CSRF 校验误拦（403）。
 *
 * 也就是说，只要中间件逻辑依赖路径，就会全线失效。
 *
 * 正确做法：优先读 `req.originalUrl`（原始请求行里的完整路径，含全局前缀），
 * 其次退回 `req.url` / `req.baseUrl + req.path`。
 * 这里统一封装，避免每个中间件各写一套拼接逻辑。
 */

/** 取出原始请求路径（不含 query string），去掉结尾多余的 '/'。 */
export function rawPath(req: Request): string {
  const candidates = [
    (req as Request & { originalUrl?: string }).originalUrl,
    req.url,
  ];
  for (const c of candidates) {
    if (!c) continue;
    // 去掉 query string
    const q = c.indexOf('?');
    const p = q >= 0 ? c.slice(0, q) : c;
    if (p && p !== '/') return p.replace(/\/+$/, '') || '/';
    // originalUrl 为 '/' 时继续尝试下一个候选
    if (p === '/' && c === candidates[0]) {
      // 首个候选只有 '/'，退而尝试 baseUrl+path
      const base = (req as Request & { baseUrl?: string }).baseUrl ?? '';
      const joined = `${base}${req.path ?? ''}`;
      if (joined && joined !== '/') return joined.replace(/\/+$/, '') || '/';
    }
  }
  return '/';
}

/**
 * 去掉全局前缀（默认 /api/v1），返回业务相对路径。
 * 用于做「是否为公开接口」这类判断时更直观。
 */
export function bizPath(req: Request, globalPrefix = '/api/v1'): string {
  const p = rawPath(req);
  if (globalPrefix && p.startsWith(globalPrefix)) {
    const rest = p.slice(globalPrefix.length);
    return rest || '/';
  }
  return p;
}
