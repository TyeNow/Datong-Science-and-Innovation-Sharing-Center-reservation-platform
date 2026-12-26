/**
 * 学年归档/解冻 · 角色校验回归
 *
 * 背景：growth-suite 的 archiveYear（冻结整学年为只读）/restoreYear（解冻）
 * 是全局管理操作，前端仅在管理员「数据治理面板」暴露。但 controller 无 @Roles，
 * service 也无任何角色校验 —— 任何登录学生都能 POST /archives 冻结全校学年数据，
 * 或 POST /archives/restore 解冻。同 service 其他管理操作（台账/评语库/量规）
 * 均已用 assertStaff 拦截，唯独这两个遗漏。
 *
 * 本测试锁住修复：两个方法开头必须调用 assertStaff(actor)。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SVC = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'growth-suite.service.ts');
const svc = readFileSync(SVC, 'utf8');

describe('学年归档/解冻 · 角色校验', () => {
  it('archiveYear 调用 assertStaff 拦截学生', () => {
    const m = svc.match(/async archiveYear\(actor: AuthUser, body: Row\) \{[\s\S]{0,200}?assertStaff\(actor,/);
    expect(m).not.toBeNull();
  });

  it('restoreYear 调用 assertStaff 拦截学生', () => {
    const m = svc.match(/async restoreYear\(actor: AuthUser, body: Row\) \{[\s\S]{0,200}?assertStaff\(actor,/);
    expect(m).not.toBeNull();
  });
});
