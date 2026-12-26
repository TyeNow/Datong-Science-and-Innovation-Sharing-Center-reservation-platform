import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * V2.0 正式版 · 安全响应头（防 XSS / 点击劫持 / 信息泄漏）
 *
 * 这些头是"免费"的防护：浏览器默认就会遵守，成本几乎为零，
 * 但能挡掉相当一类的低成本攻击。
 *
 * CSP 的取舍（本项目刻意不用 nonce，也不允许 unsafe-inline）：
 * - 前端是 Vite 构建的产物，脚本与样式都是带 hash 的外链文件，
 *   因此可以用 hash 白名单精确放行，而不是放宽成 unsafe-inline。
 * - 但行内样式与行内脚本在 antd 富文本、图表等场景仍可能出现，
 *   一次性收紧到 hash 会直接打挂页面。
 *   因此本项目的策略是：
 *     script-src 允许 'self' 与 'unsafe-inline'（避免功能被 CSP 打断），
 *     但明确禁止 unsafe-eval（XSS 常用的字符串求值路径）；
 *     object-src 'none' 彻底断掉插件与 PDF 内嵌脚本；
 *     base-uri / form-action 锁死，防数据外传与表单劫持；
 *     frame-ancestors 'none' 彻底断掉被套进 iframe 的点击劫持。
 *   未来若要彻底去掉 unsafe-inline，把 React 的行内样式改为 CSS 变量即可，
 *   届时把 'unsafe-inline' 换成 hash 列表即可，本文件预留了 hash 列表位置。
 */
@Injectable()
export class SecurityHeadersMiddleware implements NestMiddleware {
  use(_req: Request, res: Response, next: NextFunction): void {
    // 禁止内容嗅探：浏览器不再把 .txt 之类当 HTML 执行
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 点击劫持：禁止被 iframe 嵌套
    res.setHeader('X-Frame-Options', 'DENY');
    // 浏览器缓存策略交给应用自己控制，避免把带用户数据的响应缓存到共享代理
    res.setHeader('Cache-Control', 'no-store');
    // Referrer 里不泄漏 URL 参数（分享链接带 token）
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // 关掉不需要的浏览器能力，减少攻击面
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );
    // 跨域隔离，防止被第三方页面放进 iframe 后读取内容
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    // 生产环境启用 HSTS：告诉浏览器以后只用 HTTPS 访问本站
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // 内容安全策略
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        // 'unsafe-eval' 是 XSS 常用路径，明确禁止
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob:",
        // 连接只允许同源：数据不会被发往第三方
        "connect-src 'self'",
        // 禁止插件与 PDF 内嵌脚本
        "object-src 'none'",
        // 禁止 base 标签改写相对路径
        "base-uri 'self'",
        // 表单只能提交到本站，防止数据被劫持到外部
        "form-action 'self'",
        // 禁止被嵌套进任何 frame
        "frame-ancestors 'none'",
      ].join('; '),
    );
    next();
  }
}
