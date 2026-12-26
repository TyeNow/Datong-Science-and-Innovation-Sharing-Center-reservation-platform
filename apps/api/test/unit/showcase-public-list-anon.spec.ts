/**
 * 公开成果列表接口（GET /showcases）的匿名可读守卫。
 *
 * 背景：这个接口是「首页成果墙」的数据源，未登录用户也应能看（只出已发布 + publicGate）。
 * V2.9.9 之前漏了 @Public()，匿名请求被全局 JwtAuthGuard 拦成 401，前端学生页的
 * 「公开成果墙」就掉进 catch 兜底，把旧数据误显示成公开列表。
 *
 * 这里直接读控制器源码做静态断言：这层守卫只有装饰器能表达，单测跑不到 HTTP 层，
 * 静态断言是最稳的守门方式（与前端 showcase-public-flow.test.ts 同一思路）。
 *
 * 注意：后端用 jest（ts-jest），不要 import vitest。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const controller = readFileSync(
  join(__dirname, '../../src/modules/showcases/showcases.controller.ts'),
  'utf8',
);

describe('成果公开列表的匿名可读', () => {
  it('GET /showcases 列表接口带 @Public()，匿名可读', () => {
    // 取 list 方法声明前的几行，确认装饰器链里有 @Public()
    const idx = controller.indexOf('list(@Query() query');
    expect(idx).toBeGreaterThan(-1);
    const before = controller.slice(Math.max(0, idx - 600), idx);
    expect(before).toContain('@Public()');
  });

  it('按角色读详情的 for-me 接口走 @OptionalAuth()，不要求匿名用户登录', () => {
    const idx = controller.indexOf('forMe(@CurrentUser()');
    expect(idx).toBeGreaterThan(-1);
    const before = controller.slice(Math.max(0, idx - 600), idx);
    expect(before).toContain('@OptionalAuth()');
    expect(before).toContain('@Get(":id/for-me")');
  });

  it('for-me 必须声明在 :id 之前，否则会被 :id 吞掉', () => {
    const forMe = controller.indexOf('@Get(":id/for-me")');
    // 用带换行的精确行匹配，避开注释里的 "@Get(":id")" 字样
    const detail = controller.indexOf('@Get(":id")\n');
    expect(forMe).toBeGreaterThan(-1);
    expect(detail).toBeGreaterThan(-1);
    expect(forMe).toBeLessThan(detail);
  });
});
