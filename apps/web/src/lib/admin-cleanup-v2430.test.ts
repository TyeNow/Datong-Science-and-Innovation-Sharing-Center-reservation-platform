/**
 * V2.4.30 · 后台清理体验四项改动（前端侧契约）
 *
 * 这些是「入口是否真的在那儿」的守卫：页面拆分、路由、菜单、删除按钮、
 * 旧链接跳转。后端规则的行为测试放在 apps/api/test/unit/admin-cleanup-v2430.spec.ts。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const app = read('../app.tsx');
const shell = read('../components/AppShell.tsx');
const hub = read('../pages/v2/V2HubPage.tsx');
const feedback = read('../pages/admin/AdminFeedbackPage.tsx');
const requests = read('../pages/admin/AdminRequestsPage.tsx');

describe('占用平面图与班级画像已拆出成长工作台', () => {
  it('工作台页签列表里两个 tab 都不在了', () => {
    const record = hub.match(/const RECORD_TABS = \[([\s\S]*?)\];/)?.[1] ?? '';
    const support = hub.match(/const SUPPORT_TABS = \[([\s\S]*?)\];/)?.[1] ?? '';
    expect(record).not.toContain('floorplan');
    expect(support).not.toContain('classportrait');
  });

  it('旧 ?tab= 链接会跳到独立页面', () => {
    expect(hub).toContain("tabParam === 'floorplan'");
    expect(hub).toContain("tabParam === 'classportrait'");
    expect(hub).toContain('<Navigate');
  });

  it('三端都注册了独立路由，学生端没有班级画像', () => {
    expect(app.match(/path="lab-floor-plan"/g)).toHaveLength(3);
    expect(app.match(/path="class-portrait"/g)).toHaveLength(2);
    expect(app.slice(app.indexOf('path="/student"'))).not.toContain('path="class-portrait"');
  });

  it('三套侧边栏菜单都有入口，窄屏短标签也补齐了', () => {
    for (const key of [
      '/admin/lab-floor-plan', '/admin/class-portrait',
      '/teacher/lab-floor-plan', '/teacher/class-portrait',
      '/student/lab-floor-plan',
    ]) {
      expect(shell).toContain(`'${key}'`);
    }
  });
});

describe('意见反馈与学生申请都能单条删除', () => {
  it('意见反馈有单条删除函数、按钮，且勾选框不再按状态禁用', () => {
    expect(feedback).toContain('async function removeOne');
    expect(feedback).toContain("batchDeleteRecords('feedback', [it.id])");
    expect(feedback).toContain('删除记录');
    expect(feedback).not.toContain("disabled={it.status === 'resolved'");
  });

  it('学生申请有单条删除函数、按钮与状态筛选', () => {
    expect(requests).toContain('async function removeOne');
    expect(requests).toContain("batchDeleteRecords('experiment_requests', [r.id])");
    expect(requests).toContain('删除记录');
    expect(requests).toContain('statusFilter');
  });

  it('驳回入口仍然保留', () => {
    expect(requests).toContain('requestsApi.reject');
    expect(requests).toContain('<RejectDrawer');
  });

  it('两个页面删除都走统一回收站，不做物理删除', () => {
    expect(feedback).toContain("from '../../services/recycle-bin'");
    expect(requests).toContain("from '../../services/recycle-bin'");
    expect(feedback).not.toContain('apiFetch(`/feedback/');
    expect(requests).not.toContain('apiFetch(`/experiment-requests/');
  });
});
