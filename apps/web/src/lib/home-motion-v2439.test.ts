import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * V2.4.39 · 横纵联动 + 明暗衔接 契约测试
 *
 * 背景：用户反馈两点 ——
 *  1) 深色跑马灯带被 .pub-main 的大 gap 顶成「漂在白纸上的一块黑」，黑白不协调；
 *  2) 动效只有纵向，要求参考交互术语视频里「横向移动与纵向移动结合」。
 *
 * 本文件锁住修复的六个要点，任何一条被删都应红：
 *  贴合 / 顺色 / 倾斜 / drift 横移 / 卡片横向错位 / reduce 全降级。
 */

const tsx = readFileSync('src/pages/PublicHomePage.tsx', 'utf8');
const hook = readFileSync('src/hooks/useHomeMotion.ts', 'utf8');
const motion = readFileSync('src/styles/home-motion.css', 'utf8');
const premium = readFileSync('src/styles/home-premium.css', 'utf8');

describe('V2.4.39 跑马灯明暗衔接', () => {
  it('深色带用负 margin 贴住首屏，不再被 gap 顶成孤岛', () => {
    expect(motion).toContain('.pub-marquee {');
    expect(motion).toContain('margin-top: calc(-1 * clamp(56px, 7.5vw, 104px))');
    expect(premium).toContain('gap: clamp(56px, 7.5vw, 104px)');
  });

  it('带子顶色与首屏底色顺接（--ink 起头的垂直渐变），去掉上下边框', () => {
    expect(motion).toMatch(/\.pub-marquee\s*{[^}]*border-block: 0/s);
    expect(motion).toContain('linear-gradient(180deg, var(--ink) 0%');
  });

  it('V2.7.11：整条带水平拉直，且铺满整个视口宽度', () => {
    expect(motion).not.toContain('transform: rotate(-0.9deg)');
    expect(motion).not.toContain('margin-inline: calc(50% - 53vw)');
    expect(motion).not.toContain('width: 106vw');
    expect(motion).toMatch(/\.pub-marquee\s*{[^}]*transform: none/s);
    // 用 100vw + 负 margin 突破 .pub-main 的 max-width，真正铺满视口
    expect(motion).toMatch(/\.pub-marquee\s*{[^}]*width: 100vw/s);
    expect(motion).toMatch(/\.pub-marquee\s*{[^}]*margin-inline: calc\(50% - 50vw\)/s);
  });

  it('浅色内容区衬极浅冷蓝，白不再是死白', () => {
    expect(motion).toContain('#edf4fa');
  });
});

describe('V2.4.39 横向与纵向移动结合', () => {
  it('Marquee 有独立 drift 层，transform 不与 track 匀速动画互相覆盖', () => {
    expect(tsx).toContain('className="pub-marquee-drift"');
    expect(tsx.indexOf('pub-marquee-drift')).toBeLessThan(tsx.indexOf('pub-marquee-track'));
    expect(motion).toContain('.pub-marquee-drift {');
    expect(motion).toContain('translate3d(var(--marquee-drift, 0px), 0, 0)');
  });

  it('hook 在滚动帧写入 --marquee-drift，且限幅 ±260px 防夸张', () => {
    expect(hook).toContain('const drift = root.querySelector');
    expect(hook).toContain("--marquee-drift");
    expect(hook).toContain('Math.max(-260, Math.min(0');
  });

  it('卡片横向错位入场：奇数从左、偶数从右，同时保留纵向 42px 上浮', () => {
    expect(motion).toContain('--enter-x, -46px), 42px');
    expect(motion).toContain('.pub-card:nth-child(even),');
    expect(motion).toContain('--enter-x: 46px');
  });

  it('分节标题左移入场、meta 右移入场，与既有 clip 擦除叠加', () => {
    expect(motion).toContain('.pub-section-head h2 {');
    expect(motion).toContain('translateX(-30px)');
    expect(motion).toContain('.pub-section-head .meta {');
    expect(motion).toContain('translateX(30px)');
    expect(motion).toContain('clip-path: inset(0 100% 0 0)');
  });

  it('服务说明三栏按 左/中(纯纵向)/右 三方向进场', () => {
    expect(motion).toContain('.pub-guide-item:nth-child(2)');
    expect(motion).toContain('--enter-x: 0px');
  });
});

describe('V2.4.39 可访问性降级', () => {
  it('reduce 下带子回正、drift 停用、全部错位归零', () => {
    const reduceBlock = motion.slice(motion.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduceBlock).toContain('.pub-marquee {');
    expect(reduceBlock).toContain('transform: none');
    expect(reduceBlock).toContain('.pub-marquee-drift { transform: none !important; }');
    expect(reduceBlock).toContain('transform: none !important;');
  });

  it('新规则仍在 .pub 作用域内，不外溢到其它页面', () => {
    // 抽出所有顶层选择器行：要么 .pub 开头，要么 @ 规则，不允许裸元素选择器
    const ruleLines = motion
      .split('\n')
      .filter((l) => /^\S[^{]*\{\s*$/.test(l.trim()) && !l.trim().startsWith('@'));
    expect(ruleLines.length).toBeGreaterThan(0);
    for (const line of ruleLines) {
      expect(line.trim().startsWith('.pub')).toBe(true);
    }
  });
});
