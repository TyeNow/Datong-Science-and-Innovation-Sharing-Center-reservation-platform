/**
 * V2.6.8 · 教师后台两项入口调整（前端契约）
 *
 * 1. 教师不再维护实验室实拍图：页面文件、路由、侧栏入口都要删干净；
 * 2. 教师要有自己的回收站：独立页面、路由、侧栏与窄屏短标签都要在。
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const exists = (rel: string) => existsSync(fileURLToPath(new URL(rel, import.meta.url)));

const app = read('../app.tsx');
const shell = read('../components/AppShell.tsx');

describe('教师实验室实拍图页面已下线', () => {
  it('页面文件、导入和教师路由都不存在', () => {
    expect(exists('../pages/teacher/TeacherLabsPage.tsx')).toBe(false);
    expect(app).not.toContain('TeacherLabsPage');
    // 管理端的 /admin/labs 仍在，教师端那一条已删除
    expect(app.match(/path="labs"/g)).toHaveLength(1);
  });

  it('侧栏与窄屏标签不再出现教师实拍入口', () => {
    expect(shell).not.toContain("'/teacher/labs'");
    expect(shell).not.toContain("'/teacher/labs': '实拍'");
    expect(shell).toContain("'/admin/labs'");
  });
});

describe('教师回收站入口已接入', () => {
  it('三端都有回收站路由，教师端指向教师页面', () => {
    expect(app.match(/path="recycle-bin"/g)).toHaveLength(3);
    // 兼容静态导入与路由懒加载两种接入形式：只要求页面被引用即可。
    expect(app).toContain('TeacherRecycleBinPage');
    expect(app).toContain('<Route path="recycle-bin" element={<TeacherRecycleBinPage />} />');
  });

  it('教师侧栏与窄屏短标签都有入口', () => {
    expect(shell).toContain("'/teacher/recycle-bin'");
    expect(shell).toContain("'/teacher/recycle-bin': '回收站'");
  });

  it('教师回收站页面复用统一 API，且文案限定为本人删除的记录', () => {
    const page = read('../pages/teacher/TeacherRecycleBinPage.tsx');
    expect(page).toContain("from '../../services/recycle-bin'");
    expect(page).toContain('recycleBinApi.list(');
    expect(page).toContain('recycleBinApi.restore(');
    expect(page).toContain('自己删除');
  });
});
