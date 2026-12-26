import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { HTTP_CODE_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import { from, Observable, of, throwError } from "rxjs";
import { catchError, finalize, map, mergeMap } from "rxjs/operators";
import {
  GlobalIdempotencyService,
  IDEMPOTENCY_HEADER,
} from "../idempotency/global-idempotency.service";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
/** 必须明显小于 GlobalIdempotencyService 的 STALE_AFTER_SEC(30s)。 */
const HEARTBEAT_MS = 10_000;

/**
 * V1 这四个创建服务在各自的业务事务里已经做了 begin/complete，且用的是 body 里的
 * client_token。全局拦它们会造成双重领取，所以精确排除；另外只要 body 带
 * client_token 就一律跳过，避免以后新增的 V1 风格接口被漏掉。
 */
const V1_SELF_IDEMPOTENT = new Set([
  "POST /api/v1/reservations",
  "POST /api/v1/experiment-requests",
  "POST /api/v1/enrollments",
  "POST /api/v1/courses",
]);

type IdemRequest = Request & { user?: { id?: string } };

function headerValue(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

/**
 * 全局幂等拦截器（灵感 #127-4）
 *
 * 注册顺序必须在 ResponseInterceptor **之后**：这样本拦截器是内层，
 * tap 到的是 handler 的原始返回值；重放时 return of(原始值)，
 * 由外层 ResponseInterceptor 再包成 { code: 0, data }，格式和首次完全一致。
 * 若注册在它前面，重放会被包装两次，变成 data 里再套一层 code/data。
 *
 * 只对「带 Idempotency-Key 且已登录」的写请求生效，其余原样放行。
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly idem: GlobalIdempotencyService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const req = http.getRequest<IdemRequest>();
    const res = http.getResponse<Response>();
    const method = (req.method || "GET").toUpperCase();
    if (!WRITE_METHODS.has(method)) return next.handle();

    const rawKey = headerValue(req.headers[IDEMPOTENCY_HEADER]);
    const userId = req.user?.id;
    if (!rawKey || !KEY_RE.test(rawKey) || !userId) return next.handle();

    const path = (req.originalUrl || req.url || "").split("?")[0];
    if (V1_SELF_IDEMPOTENT.has(`${method} ${path}`)) return next.handle();
    const body = req.body as Record<string, unknown> | undefined;
    if (body && typeof body === "object" && "client_token" in body) return next.handle();

    const acquired = await this.idem.acquire(userId, rawKey, method, path, body ?? {});
    if (acquired.kind !== "fresh") {
      if (acquired.kind === "replay") {
        res.status(acquired.statusCode);
        res.setHeader("Idempotent-Replayed", "true");
        // V2.4.35：把「这是一次重放」也写进响应信封。
        // 公网 ESA/CDN 会剥掉自定义响应头 Idempotent-Replayed，光靠 header 时
        // 线上排障分不清「这次真执行了」还是「命中重放」，只能从数据侧反推。
        // 只加信封层的 meta.replayed，绝不碰 data —— 业务结果仍与首次一致，
        // 响应头保留给服务器本机直连调试用。
        const cached = acquired.body;
        const envelope =
          cached && typeof cached === "object" && "code" in (cached as object)
            ? { ...(cached as Record<string, unknown>), meta: { replayed: true } }
            : { code: 0, data: cached ?? {}, message: "", meta: { replayed: true } };
        return of(envelope);
      }
      return next.handle();
    }

    const key = acquired.key;
    // 长请求保活：失败降级即可，心跳写库异常不能反过来打断业务。
    const heartbeat = setInterval(() => {
      void this.idem.heartbeat(userId, key).catch(() => undefined);
    }, HEARTBEAT_MS);
    // 不能读 res.statusCode：内层拦截器执行时 Nest 还没把状态码设成 201。
    // 直接读 @HttpCode 元数据，POST 默认 201，这样重放与首次的 HTTP 状态一致。
    const statusCode =
      this.reflector.get<number>(HTTP_CODE_METADATA, context.getHandler()) ??
      (method === "POST" ? 201 : 200);
    return next.handle().pipe(
      // 只有 handler 成功才写 completed；写库失败降级放行，不能反过来把业务搞失败。
      mergeMap((result) =>
        from(this.idem.complete(userId, key, statusCode, result).catch(() => undefined)).pipe(
          map(() => result),
        ),
      ),
      // 业务抛错 → 释放 processing 键，用户改完参数立刻能重试。
      catchError((err) =>
        from(this.idem.release(userId, key).catch(() => undefined)).pipe(
          mergeMap(() => throwError(() => err)),
        ),
      ),
      finalize(() => clearInterval(heartbeat)),
    );
  }
}
