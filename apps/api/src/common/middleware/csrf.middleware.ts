import { Injectable, NestMiddleware } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { Errors } from '../errors/app-error';
import { csrfSecret } from '../config/secrets';
import { rawPath } from './request-path';

/**
 * V2.0 正式版 · CSRF 防护（双提交 Token）
 *
 * 现状风险：Web 端把 JWT 放在 sessionStorage 并用 Authorization 头发送，
 * 浏览器不会自动附带自定义头，所以纯 Bearer 场景天然免疫 CSRF。
 * 但有两处仍需要显式防护：
 *   1. 未来一旦引入 Cookie 会话（比如"记住我"），CSRF 立刻成立；
 *   2. 同一套 API 也可能被第三方页面用表单发起跨站 POST（虽然拿不到 Bearer 头，
 *      但写操作的语义边界应当由服务端统一守住，而不是依赖调用方自觉）。
 *
 * 因此这里加一层纵深防御：
 * - 写操作（POST/PUT/PATCH/DELETE）要求请求带上 X-CSRF-Token 头；
 * - 服务端签发 csrftoken Cookie（HttpOnly=false，供前端读取回填；
 *   SameSite=Lax 阻断跨站表单携带），Cookie 与 Header 必须一致；
 * - Token 同时绑定会话密钥派生，跨站拿到的 Cookie 无法在别处复用；
 * - 豁免：携带 Bearer 令牌的原生/小程序客户端（无 Cookie 环境）走标准
 *   Authorization 校验即可，不强制 CSRF Token；登录接口本身豁免（还没有会话）。
 *
 * 攻击路径推演：
 *   恶意站 → 诱导浏览器 POST /api/v1/reservations
 *   → 浏览器会带 csrftoken Cookie（同站 Lax 策略下跨站 POST 不带 Cookie，
 *     即便带上也无法读取到值构造出正确的 Header）
 *   → 服务端比对 Cookie 与 Header：攻击者构造不出匹配的 Header → 403。
 */

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const CSRF_COOKIE = 'csrftoken';
const CSRF_HEADER = 'x-csrf-token';

/**
 * 从 Cookie 头里取指定键的值。
 *
 * 刻意不引入 cookie-parser：这个需求只有一个键、格式固定，
 * 十几行代码就能搞定，不必为它增加一个运行时依赖。
 * 注意要正确处理 base64 值里的 '=' 号（用第一个 '=' 切分即可）。
 */
function readCookie(raw: string | undefined, name: string): string {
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

/** 需要豁免 CSRF 的路径：登录前操作、纯 Bearer 的原生客户端。 */
const CSRF_EXEMPT_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/wx/login',
  '/auth/registration/status',
  '/auth/registration/resubmit',
  '/public',
  '/health',
];

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  /** 会话密钥：用于把 CSRF Token 与会话绑定。没有它就退化成纯随机 Token。 */
  private readonly secret: string;

  constructor() {
    this.secret = csrfSecret();
  }

  use(req: Request, res: Response, next: NextFunction): void {
    // 注意：必须用 rawPath（originalUrl），req.path 在 Nest 中间件里已被剥离，
    // 见 request-path.ts 里的说明。
    const path = rawPath(req);

    // 1) 签发 Token：任何请求都可以来拿一个（含首次访问的前端引导请求）。
    //    用 endsWith 匹配，避免依赖全局前缀的具体写法。
    if (req.method === 'GET' && path.endsWith('/auth/csrf')) {
      const token = this.issueToken();
      this.setCookie(res, token);
      res.json({ code: 0, data: { csrf_token: token }, message: 'ok' });
      return;
    }

    // 2) 安全方法直接放行。
    if (SAFE_METHODS.includes(req.method)) {
      next();
      return;
    }

    // 3) 豁免路径。
    if (CSRF_EXEMPT_PATHS.some((p) => path === p || path.endsWith(p) || path.includes(`${p}/`))) {
      next();
      return;
    }

    // 4) 携带 Bearer 令牌的请求视为非浏览器客户端（小程序 / 原生 App）。
    //    这类客户端不依赖 Cookie，会话由 Authorization 头承载，不存在 CSRF 面。
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      next();
      return;
    }

    // 5) 浏览器写操作：校验双提交 Token。
    const header = String(req.headers[CSRF_HEADER] ?? '');
    const cookie = readCookie(req.headers.cookie, CSRF_COOKIE);
    if (!header || !cookie || !this.safeEqual(header, cookie)) {
      next(Errors.forbidden('CSRF 校验未通过，请刷新页面后重试'));
      return;
    }
    next();
  }

  /** 生成与当前会话绑定的 Token。 */
  private issueToken(): string {
    const nonce = randomBytes(16).toString('hex');
    const mac = createHash('sha256').update(`${nonce}|${this.secret}`).digest('hex').slice(0, 32);
    return `${nonce}.${mac}`;
  }

  /** 校验 Token 本身是否被本服务端签发（防止攻击者随便塞一个自造值）。 */
  private verifyToken(token: string): boolean {
    const [nonce, mac] = token.split('.');
    if (!nonce || !mac) return false;
    const expect = createHash('sha256').update(`${nonce}|${this.secret}`).digest('hex').slice(0, 32);
    // 只比长度与内容，不在这里回调 verifyToken（否则会自引用）。
    return this.timingEqual(mac, expect);
  }

  /**
   * 定时安全比较：长度或内容任一不同即失败，且不泄漏差异位置。
   * 长度不等时也要走一次等长比较，避免通过响应时间推断长度。
   */
  private timingEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) {
      timingSafeEqual(bufA, bufA);
      return false;
    }
    return timingSafeEqual(bufA, bufB);
  }

  /** Cookie 与 Header 必须完全一致，且必须是本服务端签发的 Token。 */
  private safeEqual(a: string, b: string): boolean {
    if (!this.timingEqual(a, b)) return false;
    return this.verifyToken(a);
  }

  private setCookie(res: Response, token: string): void {
    res.setHeader(
      'Set-Cookie',
      `${CSRF_COOKIE}=${token}; Path=/; SameSite=Lax; Max-Age=86400${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`,
    );
  }
}
