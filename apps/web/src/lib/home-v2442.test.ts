import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * V2.4.42 · 亮暗切换 / sticky 横滚 / 波纹 / 故障文字 契约测试
 *
 * 锁住四件事：
 *  1) 主题切换只作用于 .pub（类挂在根节点），不影响后台 / 登录页；
 *  2) 横滚是「sticky 舞台 + 滚动进度驱动 transform」，不是滚轮累加 ——
 *     这是抖动问题的根治方案，谁改回 scrollLeft 累加就应该红；
 *  3) 波纹线条组件必须自带 reduce 降级与视口外停帧；
 *  4) 故障文字三层 + 随机低频触发，不是一直抖。
 */

const page = readFileSync('src/pages/PublicHomePage.tsx', 'utf8');
const hook = readFileSync('src/hooks/useHomeMotion.ts', 'utf8');
const dark = readFileSync('src/styles/home-dark.css', 'utf8');
const toggle = readFileSync('src/components/HomeThemeToggle.tsx', 'utf8');
const waves = readFileSync('src/components/WavyLines.tsx', 'utf8');
const glitch = readFileSync('src/components/GlitchLine.tsx', 'utf8');

describe('V2.4.42 亮暗切换', () => {
  it('按钮挂在一键登录 / 进入工作台之后，且只有首页有', () => {
    expect(page).toContain('<HomeThemeToggle onChange={applyTheme} />');
    expect(page).toContain("root.classList.toggle('is-light', theme === 'light')");
    // 主题类只写 .pub 作用域
    expect(dark).toContain('.pub.is-light {');
    // 不允许全局 :root / body 级主题覆盖
    expect(dark).not.toMatch(/^body\.is-light/m);
  });

  it('偏好持久化到 localStorage，读取失败有兜底', () => {
    expect(toggle).toContain("localStorage.getItem(STORAGE_KEY)");
    expect(toggle).toContain("localStorage.setItem(STORAGE_KEY, next)");
    expect(toggle).toContain("return 'dark'");
  });
});

describe('V2.4.42 sticky 横滚', () => {
  it('舞台结构：stage > viewport(sticky) > rail，进度驱动 translateX', () => {
    expect(page).toContain('data-rail-stage');
    expect(hook).toContain("rail.style.transform = `translate3d(${(-progress * distance).toFixed(2)}px, 0, 0)`");
    expect(hook).toContain('stage.style.height');
    expect(dark).toMatch(/\.pub \.pub-rail-viewport\s*{[^}]*position:\s*sticky/s);
  });

  it('旧滚轮累加实现已彻底移除，防止两套机制打架', () => {
    expect(hook).not.toContain('railWheel');
    expect(hook).not.toContain("rail.scrollLeft +=");
  });

  it('数据异步到达后重新测量舞台（ResizeObserver）', () => {
    expect(hook).toContain('stageObserver');
    expect(hook).toContain('measureStages()');
  });
});

describe('V2.4.42 波纹与故障文字', () => {
  it('波纹：reduce 不渲染 + 视口外停帧 + 限幅防尖刺', () => {
    expect(waves).toContain("prefers-reduced-motion: reduce");
    expect(waves).toContain('IntersectionObserver');
    expect(waves).toContain('p.cursor.x = 90');
  });

  it('故障文字：三层 + 随机 4.5~9s 触发，而非持续抖动', () => {
    expect(glitch).toContain('pub-glitch-layer--r');
    expect(glitch).toContain('pub-glitch-layer--c');
    expect(glitch).toContain('4500 + Math.random() * 4500');
    expect(dark).toContain('@keyframes pub-glitch-shift-r');
  });
});

describe('V2.4.42 配色去刺眼', () => {
  it('荧光蓝 #7fc4f2 / #a8e0ff 已从深色主题移除，改雾青强调', () => {
    expect(dark).toContain('--ink-accent: #8fb3c9;');
    expect(dark).not.toMatch(/--ink-accent:\s*#7fc4f2/);
    expect(dark).not.toContain('#a8e0ff');
  });
});
