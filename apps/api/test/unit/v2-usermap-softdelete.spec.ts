/**
 * V2 用户映射 · 已删除用户可见性回归
 *
 * 背景：v2.service.userMap 被项目列表/详情、评估列表、量表结果、共建帖等
 * 6+ 个读接口复用，用于把一批 userId 映射成姓名/角色/班级。原实现查 user 时
 * 只写 where: { id: { in: clean } }，未带 deletedAt: null —— 已软删用户
 * （毕业学生、离职教师）的真名仍会出现在这些列表里。
 *
 * 同模块及全库其它用户查询（mail-notifier / classes / experiment-requests 等）
 * 一律带 deletedAt: null，这里属口径遗漏。本测试锁住修复：映射必须排除软删用户。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'v2.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('V2 用户映射 · 已删除用户视为不存在', () => {
  it('userMap 查询用户时带 deletedAt: null', () => {
    // 取 userMap 方法体（到下一个私有方法 activeRubric 之前）
    const m = src.match(/private async userMap[\s\S]*?\n {2}}\n\n {2}private async activeRubric/);
    expect(m).not.toBeNull();
    const block = m![0];
    expect(block).toContain('user.findMany');
    expect(block).toMatch(/deletedAt:\s*null/);
  });

  it('userMap 的目标 where 仍是 id IN（修复只加软删过滤，不改范围）', () => {
    const m = src.match(/private async userMap[\s\S]*?\n {2}}\n\n {2}private async activeRubric/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('id: { in: clean }');
  });
});
