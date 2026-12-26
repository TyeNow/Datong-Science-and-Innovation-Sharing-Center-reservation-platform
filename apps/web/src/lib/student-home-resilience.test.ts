/**
 * V2.7.13 · 学生首页请求解耦
 *
 * 回归点：四个独立请求用 Promise.all 耦合，任一失败（如通知接口 500）
 * 会让课程 / 申请列表一起清空，并显示「本周暂无开放名额」的错误文案。
 * 修复：Promise.allSettled，每块数据独立落地，失败只影响对应区块。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  fileURLToPath(new URL('../pages/student/StudentHomePage.tsx', import.meta.url)),
  'utf8',
);

describe('V2.7.13 · 学生首页请求解耦', () => {
  it('用 allSettled 而不是 Promise.all，避免单点失败清空全部', () => {
    expect(src).toContain('Promise.allSettled');
    expect(src).not.toMatch(/Promise\.all\(\[/);
  });

  it('四个请求仍在列表里，且分别处理结果', () => {
    expect(src).toContain('requestsApi.list');
    expect(src).toContain('coursesApi.list');
    expect(src).toContain('notificationsApi.list');
    expect(src).toContain('notificationsApi.unread');
  });
});
