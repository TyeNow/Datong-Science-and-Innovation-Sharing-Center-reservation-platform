/**
 * V2.6.9 · 分角色设置中心 + 两个回归 bug
 *
 * 锁定：
 *  1) 三种角色都有 /settings 路由，统一指向 SettingsPage；
 *  2) 顶部「账号设置」指向角色设置中心，不再直跳邮箱页；
 *  3) 学生有昵称提交/审核状态，管理员有昵称审核 + 系统配置聚合；
 *  4) 成果删除审核页的「去回收站」按角色跳，教师不再被甩到管理端路由（登录页）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const app = read('../app.tsx');
const shell = read('../components/AppShell.tsx');
const settings = read('../pages/SettingsPage.tsx');
const deletions = read('../pages/admin/AdminShowcaseDeletionsPage.tsx');
const auth = read('../services/auth.ts');
const resources = read('../services/resources.ts');

describe('设置中心 · 三角色路由与入口', () => {
  it('三种角色都有 settings 路由指向 SettingsPage', () => {
    // 兼容静态导入与路由懒加载两种接入形式：只要求页面被引用即可。
    expect(app).toContain('SettingsPage');
    expect(app.match(/path="settings" element=\{<SettingsPage \/>\}/g)).toHaveLength(3);
  });

  it('V2.7.10：系统运维融合进设置中心，老 settings/system 链接重定向', () => {
    expect(app).toContain('path="settings/system" element={<Navigate to="/admin/settings" replace />}');
    expect(settings).toContain('<AdminSystemSettingsPage embedded />');
  });

  it('V2.7.10：账号设置从右上角移到侧栏（三角色均有设置入口，顶栏不再有按钮）', () => {
    expect(shell).not.toContain('aria-label="账号设置"');
    expect(shell).toContain("key: '/admin/settings', label: '设置'");
    expect(shell).toContain("key: '/teacher/settings', label: '设置'");
    expect(shell).toContain("key: '/student/settings', label: '设置'");
  });
});

describe('设置中心 · 角色差异化内容', () => {
  it('学生有昵称提交与审核状态展示', () => {
    expect(settings).toContain("role === 'student'");
    expect(settings).toContain('<NicknameCard');
    expect(settings).toContain('submitNickname');
    expect(settings).toContain('nickname_reject_reason');
  });

  it('管理员有昵称审核与系统配置入口聚合', () => {
    expect(settings).toContain('role === \'admin\' ? <NicknameReviewCard');
    expect(settings).toContain('usersApi.nicknameRequests');
    expect(settings).toContain("label: '邮件投递'");
    expect(settings).toContain("label: 'AI 助手设置'");
    expect(settings).toContain("label: '教程文案'");
    expect(settings).toContain("label: '迁移核对'");
    expect(settings).toContain("label: '数据导出'");
    // V2.7.10：系统运维已内联为本页卡片，不再是 tools 里的独立跳转入口
    expect(settings).not.toContain("label: '系统设置'");
  });

  it('教师有任教班级入口', () => {
    expect(settings).toContain("role === 'teacher'");
    expect(settings).toContain("nav('/teacher/my-classes')");
  });

  it('前端 API 提供昵称提交与三项审核接口', () => {
    expect(auth).toContain("'/auth/nickname'");
    expect(resources).toContain('/users/nickname-requests');
    expect(resources).toContain('approveNickname');
    expect(resources).toContain('rejectNickname');
  });
});

describe('回归 bug · 成果删除审核页去回收站按角色跳转', () => {
  it('教师跳教师回收站，管理员跳管理端回收站', () => {
    expect(deletions).toContain("import { getUser } from '../../stores/session'");
    expect(deletions).toContain("getUser()?.role");
    expect(deletions).toContain("role === 'teacher' ? '/teacher/recycle-bin' : '/admin/recycle-bin'");
    expect(deletions).not.toContain("navigate('/admin/recycle-bin')");
  });
});
