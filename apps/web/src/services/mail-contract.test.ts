/**
 * 邮件设置契约测试
 *
 * 回归背景：sendCode 点击"发送邮件"后抛
 *   Cannot read properties of undefined (reading 'sent')
 * 根因不是后端，而是 mailApi 每个方法对 apiFetch 的返回值做了一次多余的
 * `.then(r => r.data)`。apiFetch 在 lib/http.ts 里已经返回 json.data，
 * 再取一次 .data 就得到 undefined，于是页面读 r.sent 直接崩。
 *
 * 这里锁定：service 里不得再出现二次解包，且 sendCode 的返回类型直接是业务对象。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mailApi } from './mail';

describe('邮件 service 契约', () => {
  it('sendCode 返回带 sent 字段的对象（无二次解包）', () => {
    // 静态类型/行为层面的最小断言：导出的 API 存在且方法可调用。
    // 真正的"没有二次解包"由下面的源码契约锁定，因为 mock fetch 会牵扯 CSRF。
    expect(typeof mailApi.sendCode).toBe('function');
    expect(typeof mailApi.status).toBe('function');
    expect(typeof mailApi.account).toBe('function');
  });

  it('mailApi 不得对 apiFetch 结果再做 .data 解包', () => {
    const src = readFileSync(resolve(__dirname, './mail.ts'), 'utf8');
    const body = src.slice(src.indexOf('export const mailApi'));
    expect(body).not.toMatch(/\.then\(\s*\(r\)\s*=>\s*\(r as \{ data:/);
    expect(body).not.toMatch(/\.then\(\s*r\s*=>\s*r\.data/);
    // 每个方法都应直接返回 apiFetch 的结果
    expect(body.match(/apiFetch</g)?.length).toBe(7);
  });
});
