import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * V2.6 · 请求体归一化（把「无 body 的写请求」从 500 拉回 400/200）
 *
 * 坑位记录（这是实际踩到的线上 500）：
 * Express 5 的 `express.json()` 只在请求带 `Content-Type: application/json`
 * 时才解析请求体；不带 Content-Type（或者带了别的类型）时，`req.body` 会
 * **保持 undefined**，而不是 Express 4 时代的空对象。
 *
 * 于是：Nest 的 `@Body() body` 拿到 undefined → 透传到 service 层 →
 * service 里一句 `body.is_pinned` 就抛 `TypeError: Cannot read properties
 * of undefined` → 全局过滤器兜成 500「服务器内部错误」。
 *
 * 受影响的是所有用裸对象接收请求体的接口（`@Body() body: Record<string,
 * unknown>` 这类）。带 DTO 类的接口不受影响：全局 ValidationPipe 会在
 * 参数元数据里认出 DTO，缺字段时直接 400。
 *
 * 这里在中间件层把缺失的请求体统一补成空对象：
 *   - 缺字段的接口照旧由各自 service / DTO 判定，报 400「参数校验失败」；
 *   - 本就允许空体的接口（比如只改一个可选字段的 PATCH）照常 200。
 * 无论哪种，都不会再出现「调用方没传 body → 服务器内部错误」这种
 * 把客户端问题伪装成服务端故障的响应。
 *
 * 放在中间件链而不是改每个 service 的入参，是因为根因在框架层：
 * 与其让 60 多个 service 方法各自记得判空，不如在入口统一一次。
 */
/**
 * PostgreSQL 的 text/varchar 不接受 NUL(0x00)：一旦查询参数或请求体里带它，
 * Prisma 会抛 `22021 invalid byte sequence for encoding "UTF8": 0x00`，
 * 被全局过滤器兜成 500 并在日志留下 unhandled ERROR。
 * 复制粘贴、URL 里的 %00、恶意构造都可能带入，属于客户端输入，
 * 因此在入口统一剥离，而不是让每个 service 记得清洗。
 */
function stripNul(value: unknown): unknown {
  // eslint-disable-next-line no-control-regex -- 有意剥离 NUL：PostgreSQL text 不接受 0x00
  if (typeof value === 'string') return value.replace(/\u0000/g, '');
  if (Array.isArray(value)) return value.map(stripNul);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      (value as Record<string, unknown>)[key] = stripNul((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

@Injectable()
export class BodyNormalizerMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    // 只补 undefined / null：body 已经是对象时原样放行，
    // 不去动数组、字符串这类合法的 JSON 值（ValidationPipe 会按 DTO 判定）。
    if (req.body === undefined || req.body === null) {
      req.body = {};
    }
    // query 与 body 中的 NUL 字节统一剥离，避免下游 $queryRaw / findMany
    // 把它当字面量传给 PostgreSQL 触发 22021（500 + unhandled ERROR）。
    stripNul(req.body);
    // Express 5 的 req.query 是惰性 getter，改它返回的对象不会写回；
    // 必须构造清洗后的新对象再用 defineProperty 覆盖该 getter。
    const cleanQuery = stripNul({ ...req.query });
    Object.defineProperty(req, 'query', { value: cleanQuery, writable: true, configurable: true });
    next();
  }
}
