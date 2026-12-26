import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { Response } from "express";
import { AppError } from "../errors/app-error";
import { mapPgError } from "../errors/pg-error";

/**
 * V2.0 正式版 · 错误脱敏
 *
 * 目标：客户端看到的是"人能读懂、且不含内部信息"的提示；
 * 完整细节（堆栈、SQL 片段、约束名）只进服务端日志。
 *
 * 曾经的三类泄漏：
 * 1. 未捕获异常只回了统一文案但日志里信息不足——这里补齐日志；
 * 2. HttpException 的 body 里可能带框架内部结构；
 * 3. 5xx 响应里带 `data` 里的原始异常对象。
 *
 * 现在的规则：
 * - 4xx：可以返回业务提示（这是给用户看的，不是泄漏）；
 * - 5xx：一律返回统一文案"服务器内部错误"，细节只写日志；
 * - 例外：50302（维护模式）——管理员自己写的公告就是要给用户看的，
 *   不属于内部信息，所以按原样透出。其余 5xx 仍然脱敏。
 * - 生产环境额外把 SQLSTATE、约束名、表名、路径从 4xx 提示里剔除。
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);
  private readonly isProd = process.env.NODE_ENV === "production";

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof AppError) {
      if (exception.code === 42902) res.setHeader("Retry-After", "300");
      if (exception.code === 42901) res.setHeader("Retry-After", "60");
      // 5xx 的 AppError 同样可能带内部细节（例如"数据库 users 表连接失败"），
      // 与 HttpException 走同一套脱敏规则：客户端只拿统一文案，细节进日志。
      // 例外：50302 维护模式的文案是管理员写给用户看的公告，必须透出。
      const exposeMessage = exception.code === 50302;
      if (exception.httpStatus >= 500) {
        this.logger.error(`unhandled app error ${exception.code}: ${exception.message}`);
        res.status(exception.httpStatus).json({
          code: exception.code,
          data: {},
          message: exposeMessage ? exception.message : "服务器内部错误",
        });
        return;
      }
      res.status(exception.httpStatus).json({
        code: exception.code,
        data: exception.data,
        message: exception.message,
      });
      return;
    }
    const mapped = mapPgError(exception);
    if (mapped) {
      res.status(mapped.httpStatus).json({
        code: mapped.code,
        data: mapped.data,
        message: mapped.message,
      });
      return;
    }
    // Express body-parser（http-errors）抛出的 PayloadTooLargeError 等并不是
    // Nest 的 HttpException 实例，但自带数字 status / statusCode 与 type。
    // 不识别它们会让「请求体超限」掉进兜底变成 500 并打印 unhandled 错误堆栈。
    const rawStatus =
      (exception as { status?: unknown; statusCode?: unknown } | null)?.status ??
      (exception as { statusCode?: unknown } | null)?.statusCode;
    const httpErrStatus = typeof rawStatus === "number" ? rawStatus : null;
    const errType = String((exception as { type?: unknown } | null)?.type ?? "");
    if (!(exception instanceof HttpException) && httpErrStatus !== null && httpErrStatus >= 400 && httpErrStatus < 500) {
      const isTooLarge = httpErrStatus === 413 || errType === "entity.too.large";
      const text = isTooLarge
        ? "请求体过大，请压缩附件或分片提交"
        : errType === "entity.parse.failed"
          ? "请求体不是合法的 JSON"
          : httpErrStatus === 400
            ? "请求参数或请求体格式不正确"
            : "请求无法处理";
      const code =
        httpErrStatus === 400
          ? 40001
          : httpErrStatus === 401
            ? 40101
            : httpErrStatus === 403
              ? 40301
              : httpErrStatus === 404
                ? 40401
                : httpErrStatus === 413
                  ? 41301
                  : httpErrStatus * 100;
      res.status(httpErrStatus).json({ code, data: {}, message: text });
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === "string"
          ? body
          : (body as { message?: string | string[] }).message;
      const text = Array.isArray(message) ? message.join("; ") : message || exception.message;
      const code = status === 400 ? 40001 : status === 401 ? 40101 : status === 403 ? 40301 : status === 404 ? 40401 : 50000;
      // NestJS 对「路由不存在」默认回 "Cannot GET /api/v1/xxx"。
      // 脱敏后会变成半截机器话（如「Cannot GET 路径数据/0000…」），用户看不懂。
      // 这类没有业务 message 的 404 直接给统一中文提示；真正的业务 404
      // （Errors.notFound("成果不存在")）走 sanitize，保留人话细节。
      const isFramework404 =
        status === 404 && /^Cannot (?:GET|POST|PUT|PATCH|DELETE)\s/i.test(text);
      // 4xx 是给用户看的业务提示，可以返回；5xx 只给统一文案。
      const safe =
        status >= 500
          ? "服务器内部错误"
          : isFramework404
            ? "请求的功能不存在"
            : this.sanitize(text);
      if (status >= 500) {
        this.logger.error(`unhandled http ${status}: ${text}`);
      }
      res.status(status).json({ code, data: {}, message: safe });
      return;
    }
    // 未捕获异常：完整信息只进日志，客户端只拿统一文案。
    this.logger.error(
      `unhandled: ${exception instanceof Error ? (exception.stack ?? exception.message) : String(exception)}`,
    );
    res.status(500).json({ code: 50000, data: {}, message: "服务器内部错误" });
  }

  /**
   * 4xx 提示里剔除内部信息。
   * 常见泄漏形态：表名（users/reservations）、SQL 片段（SELECT ...）、
   * 约束名（users_principal_key）、文件路径。
   */
  private sanitize(text: string): string {
    let out = text;
    if (this.isProd) {
      out = out.replace(/\b\w+_\w+_(?:key|fk|idx|unique|check)\b/gi, "该数据");
      out = out.replace(/\b(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]*$/i, "");
      out = out.replace(/\b(?:v2_\w+|reservations|users|labs|courses|showcases|notifications)\b/gi, "数据");
      out = out.replace(/(?:\/[\w.-]+){2,}\/?/g, "路径");
    }
    // 无论环境，都不把异常类名暴露给用户
    out = out.replace(/\b(?:Error|TypeError|ReferenceError|SyntaxError)\b\s*:\s*/g, "");
    return out.trim().slice(0, 300) || "请求无法处理";
  }
}
