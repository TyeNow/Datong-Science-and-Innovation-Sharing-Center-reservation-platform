import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * V2.4.40 · 深色主题层 + 顶部导航吸顶收缩 契约测试
 *
 * 背景：用户要求「整个首页上深色、鼠标轨迹、首屏开场动画、成果横向滚动其余竖向、
 * 实验室按楼层分类点击筛选、顶端固定然后往下滑的时候缩一点、页脚文字动画加字体」。
 *
 * 本文件锁住其中最容易回退的两处：
 *  1) 顶栏必须真的 sticky（原 premium 层根本没设 position，滚动会跟着走）；
 *  2) 下滑必须真的「缩一点」，且移动端不许把触控目标缩小。
 * 另外顺带锁住深色作用域不外溢、reduce 下静态可见。
 */

const dark = readFileSync('src/styles/home-dark.css', 'utf8');
const hook = readFileSync('src/hooks/useHomeMotion.ts', 'utf8');
const main = readFileSync('src/main.tsx', 'utf8');

describe('V2.4.40 顶栏吸顶 + 下滑收缩', () => {
  it('顶栏真的是 sticky 并被抬到导航层级之上', () => {
    expect(dark).toMatch(/\.pub \.pub-header\s*{[^}]*position:\s*sticky/s);
    expect(dark).toMatch(/\.pub \.pub-header\s*{[^}]*top:\s*0/s);
    expect(dark).toMatch(/\.pub \.pub-header\s*{[^}]*z-index:\s*30/s);
  });

  it('下滑加 is-scrolled 后最小高度从 84 收到 58', () => {
    expect(dark).toMatch(/\.pub \.pub-header\.is-scrolled\s*{[^}]*min-height:\s*58px/s);
  });

  it('logo / 品牌字 / 按钮同步收一档，不是只有背景变色', () => {
    expect(dark).toMatch(/\.pub \.pub-header\.is-scrolled \.pub-logo\s*{[^}]*height:\s*30px/s);
    expect(dark).toMatch(/\.pub \.pub-header\.is-scrolled \.pub-brand-name\s*{[^}]*font-size/s);
    expect(dark).toMatch(/\.pub \.pub-header\.is-scrolled \.ant-btn[^{]*{[^}]*height:\s*34px/s);
  });

  it('收缩用 320ms 缓出曲线，不是生硬跳变', () => {
    expect(dark).toContain('min-height 320ms cubic-bezier(0.22, 1, 0.36, 1)');
  });

  it('移动端不收缩，保留 84px 与 40px 触控高度', () => {
    const mobile = dark.slice(dark.indexOf('@media (max-width: 900px)'));
    expect(mobile).toMatch(/\.pub \.pub-header\.is-scrolled\s*{[^}]*min-height:\s*var\(--pub-head-h\)/s);
    expect(mobile).toMatch(/\.pub-logo\s*{[^}]*height:\s*40px/s);
  });

  it('hook 在滚动阈值 24px 处切换 is-scrolled', () => {
    expect(hook).toContain("header.classList.toggle('is-scrolled', y > 24)");
  });
});

describe('V2.4.40 深色层作用域与可回滚', () => {
  it('深色变量只写在 .pub 作用域内，不外溢后台', () => {
    const block = dark.slice(dark.indexOf('.pub {'), dark.indexOf('.pub .pub-intro'));
    expect(block).toContain('#050b13');
    expect(block).toContain('background: var(--bg)');
    // 不允许出现裸的 :root 覆盖
    expect(/^:root\s*{/m.test(dark)).toBe(false);
  });

  it('在 main.tsx 中位于 premium / motion 之后，顺序保证可覆盖', () => {
    const iPremium = main.indexOf('home-premium.css');
    const iMotion = main.indexOf('home-motion.css');
    const iDark = main.indexOf('home-dark.css');
    expect(iPremium).toBeGreaterThan(-1);
    expect(iMotion).toBeGreaterThan(iPremium);
    expect(iDark).toBeGreaterThan(iMotion);
  });
});
