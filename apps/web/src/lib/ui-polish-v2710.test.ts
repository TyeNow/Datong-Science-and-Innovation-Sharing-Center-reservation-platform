/**
 * V2.7.10 · 交付前 UI 收敛契约
 *
 * 锁定本轮六项改动：
 *  1) 账号设置入口从右上角移到各角色侧栏；
 *  2) 管理员侧栏不再显示配置类入口（数据导出 / 迁移 / 教程 / AI / 邮件 / 系统设置）；
 *  3) 系统设置内容内联进设置中心，老路由重定向；
 *  4) 开屏动画改为纯淡化（不再描边 / 爆散 / clip 擦除）；
 *  5) 首页底部跑马灯拉直（不再倾斜、不再撑出视口）；
 *  6) 简介 / 预约段透视加强（分栏格透视汇聚 + 放射线更清晰 + 纸面梯形）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const shell = read('../components/AppShell.tsx');
const settings = read('../pages/SettingsPage.tsx');
const sysPage = read('../pages/admin/AdminSystemSettingsPage.tsx');
const app = read('../app.tsx');
const heroIntro = read('../components/HeroIntro.tsx');
const indexHtml = read('../../index.html');
const motion = read('../styles/home-motion.css');
const paper = read('../styles/record-paper.css');

describe('V2.7.10 · 设置入口收敛', () => {
  it('右上角不再有账号设置按钮', () => {
    expect(shell).not.toContain('aria-label="账号设置"');
    expect(shell).not.toContain('>账号设置<');
  });

  it('三个角色的侧栏都有设置入口', () => {
    expect(shell).toContain("key: '/admin/settings', label: '设置'");
    expect(shell).toContain("key: '/teacher/settings', label: '设置'");
    expect(shell).toContain("key: '/student/settings', label: '设置'");
  });

  it('管理员侧栏不再显示配置类入口', () => {
    for (const key of [
      '/admin/export',
      '/admin/migration',
      '/admin/guide',
      '/admin/ai',
      '/admin/mail',
      '/admin/settings/system',
    ]) {
      expect(shell).not.toContain(`key: '${key}'`);
    }
  });

  it('系统设置内容内联进设置中心，老路由重定向', () => {
    expect(settings).toContain('<AdminSystemSettingsPage embedded />');
    expect(settings).not.toContain("label: '系统设置'");
    expect(app).toContain('path="settings/system" element={<Navigate to="/admin/settings" replace />}');
  });

  it('系统设置页支持 embedded 模式', () => {
    expect(sysPage).toContain('embedded');
    expect(sysPage).toContain('embedded ?');
  });
});

describe('V2.7.10 → V2.7.11 · 开屏（前置描边恢复 + 结尾淡出）', () => {
  it('前置描边恢复、结尾只淡出；不再爆散 / clip 擦除', () => {
    expect(indexHtml).toContain('stroke-dasharray');
    expect(indexHtml).toContain('@keyframes boot-draw');
    expect(indexHtml).not.toContain('@keyframes boot-burst');
    expect(indexHtml).not.toContain('clip-path: inset(0 0 100% 0)');
    expect(indexHtml).toContain('@keyframes boot-fade-out');
  });

  it('React 端兜底时长与新时间线对齐', () => {
    expect(heroIntro).toContain('TOTAL_MS = 2700');
  });
});

describe('V2.7.10 → V2.7.11 · 跑马灯（水平 + 铺满视口）', () => {
  it('深色带水平不倾斜，且用 100vw 铺满视口', () => {
    const block = motion.slice(motion.indexOf('.pub-marquee {'), motion.indexOf('.pub-marquee-drift'));
    expect(block).not.toContain('rotate(-0.9deg)');
    expect(block).not.toContain('rotate(');
    expect(block).toContain('width: 100vw');
    expect(block).toContain('margin-inline: calc(50% - 50vw)');
  });
});

describe('V2.7.10 · 透视加强', () => {
  it('分栏格用透视变换向消失点汇聚', () => {
    expect(paper).toMatch(/\.pub\.pub \.pub-chamber-cols\s*\{[^}]*perspective\(/s);
    expect(paper).toMatch(/\.pub\.pub \.pub-chamber-cols\s*\{[^}]*rotateX\(/s);
  });

  it('放射线更清晰（提高不透明度并收窄中心淡出）', () => {
    const block = paper.slice(paper.indexOf('.pub-chamber-rays {'), paper.indexOf('.pub-chamber-cols {'));
    expect(block).toContain('opacity: 0.92');
    expect(block).toContain('transparent 0 38%');
  });

  it('纸面保持平整不旋转，守住正文可读性（大字被挡在纸后）', () => {
    // 纸面一旦绕 X 轴倾斜就会在 preserve-3d 里钻到背景大字后面，正文被透字干扰（实测）
    const sheetBlock = paper.slice(paper.indexOf('.pub-chamber-sheet {'), paper.indexOf('.pub-chamber-paper {'));
    const transformLine = sheetBlock.split('\n').find((l) => /^\s*transform:/.test(l)) ?? '';
    expect(transformLine).not.toMatch(/rotateX|rotateY|rotate3d/);
    expect(transformLine).toContain('translate(-50%, -50%)');
  });
});
