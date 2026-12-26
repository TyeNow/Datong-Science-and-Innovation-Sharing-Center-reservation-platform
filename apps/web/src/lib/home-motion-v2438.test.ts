/**
 * V2.4.38 · 首页「动效与交互」重做（前端契约）
 *
 * 用户明确反馈：上一版只学了配色与版式，没学到参考站的动画与交互设计。
 * 这一版参考的是可落地的技术模式，而不是颜色：
 *   逐字符拆分 + 行遮罩升起、双层字符翻转 CTA、磁性按钮、鼠标跟随光晕、
 *   clip-path 分节擦除、无限跑马灯、scroll spy、方向感知顶栏、
 *   装饰层滚动视差、数字计数、expo-out 锚点滚动。
 *
 * 同时锁住内容优先级：成果第一、实验室第二、开放课程最后。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const page = read('../pages/PublicHomePage.tsx');
const hook = read('../hooks/useHomeMotion.ts');
const motion = read('../styles/home-motion.css');
const premium = read('../styles/home-premium.css');
const main = read('../main.tsx');
const pkg = read('../../package.json');

describe('V2.4.38 · 内容顺序：成果 → 实验室 → 开放课程（最后）', () => {
  it('页面 DOM 里成果在实验室之前、实验室在开放课程之前', () => {
    const showcases = page.indexOf('id="pub-showcases"');
    const labs = page.indexOf('id="pub-labs"');
    const courses = page.indexOf('id="pub-courses"');
    expect(showcases).toBeGreaterThan(-1);
    expect(labs).toBeGreaterThan(-1);
    expect(courses).toBeGreaterThan(-1);
    expect(showcases).toBeLessThan(labs);
    expect(labs).toBeLessThan(courses);
  });

  it('V2.7.11：开放课程移到透视组之前、实验室之后', () => {
    const labs = page.indexOf('id="pub-labs"');
    const courses = page.indexOf('id="pub-courses"');
    const about = page.indexOf('id="pub-about"');
    expect(labs).toBeLessThan(courses);
    expect(courses).toBeLessThan(about);
  });

  it('导航顺序与页面顺序一致，且首屏主 CTA 指向成果', () => {
    const nav = ["{ id: 'pub-showcases'", "{ id: 'pub-labs'", "{ id: 'pub-steps'", "{ id: 'pub-courses'"];
    const positions = nav.map((token) => page.indexOf(token));
    expect(positions.every((p) => p > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(page).toContain('label="看看成果" target="pub-showcases"');
    expect(page).toContain('label="实验室一览" target="pub-labs"');
  });
});

describe('V2.4.38 · 动效层加载与作用域', () => {
  it('新样式在版式层之后引入，覆盖顺序稳定', () => {
    expect(main.indexOf("import './styles/home-motion.css'")).toBeGreaterThan(
      main.indexOf("import './styles/home-premium.css'"),
    );
  });

  it('新样式所有顶层选择器都以 .pub 开头，零外链 / 零新增依赖', () => {
    const selectors = motion
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => (line.startsWith('.') || line.startsWith('#') || line.startsWith('body')) && line.includes('{'));
    expect(selectors.length).toBeGreaterThan(20);
    for (const selector of selectors) {
      expect(selector, `越界选择器：${selector}`).toContain('.pub');
    }
    expect(motion).not.toContain('@import');
    expect(motion).not.toMatch(/url\(\s*['"]?\s*https?:/);
    for (const lib of ['framer-motion', 'gsap', 'aos', 'lottie', 'animejs']) {
      expect(pkg).not.toContain(lib);
      expect(page).not.toContain(lib);
      expect(hook).not.toContain(lib);
    }
  });

  it('上一版版式层未被改动，仍可独立回滚', () => {
    expect(premium).toContain('@keyframes pub-rise');
    expect(premium).toContain('overflow-x: clip');
    expect(premium).toContain('72px');
  });
});

describe('V2.4.38 · 参考站交互模式逐条落地', () => {
  it('逐字符拆分标题：--i 错峰、行遮罩、is-title-in 终态', () => {
    expect(page).toContain('data-split-title');
    expect(page).toContain("Array.from(line).map");
    expect(page).toContain("'--i': lineIndex * 4 + i");
    expect(motion).toContain('.pub.is-motion-ready .pub-title-line');
    expect(motion).toContain('translate3d(0, 108%, 0) rotate(5deg)');
    expect(motion).toContain('calc(var(--i, 0) * 52ms)');
    expect(motion).toContain('.is-title-in .pub-char');
  });

  it('双层字符翻转 CTA + 磁性位移（wodniack s-cta-char）', () => {
    // MagneticCta 组件内两层文字切片；首屏复用该组件渲染两个 CTA
    expect((page.match(/className="pub-cta-slice"/g) ?? []).length).toBe(2);
    expect((page.match(/<MagneticCta /g) ?? []).length).toBe(2);
    expect(page).toContain('data-magnetic=""');
    expect(motion).toContain('.pub-cta-slice:last-child');
    expect(motion).toContain('transform: translate3d(0, 100%, 0)');
    expect(motion).toContain('var(--mag-x, 0px)');
    expect(motion).toContain('--pub-ease-inout: cubic-bezier(0.86, 0, 0.07, 1)');
  });

  it('clip-path 分节擦除代替纯淡入', () => {
    expect(motion).toContain('clip-path: inset(0 100% 0 0)');
    expect(motion).toContain('clip-path: inset(0 0 0 0)');
    expect(motion).toContain('[data-reveal] .pub-section-head h2');
    expect(motion).toContain('.pub-steps li');
  });

  it('无限跑马灯：两组内容 + 轨道 -50% 无缝循环', () => {
    expect(page).toContain('[0, 1].map((copy)');
    expect(page).toContain('pub-marquee-group');
    expect(motion).toContain('@keyframes pub-marquee-scroll');
    expect(motion).toContain('translate3d(-50%, 0, 0)');
    // V2.7.11：hover 不再暂停，鼠标停留时也匀速无缝循环
    expect(motion).not.toContain('animation-play-state: paused');
  });

  it('滚动驱动：装饰层视差、鼠标跟随光晕、方向感知顶栏、scroll spy', () => {
    expect(hook).toContain("style.setProperty('--art-shift'");
    expect(hook).toContain("style.setProperty('--art-rotate'");
    expect(hook).toContain("style.setProperty('--mx'");
    // V2.4.40 变更：顶栏按用户要求改为常驻吸顶（「顶端固定，往下滑缩一点」），
    // is-hidden 方向感知已移除 —— 契约同步改为断言不再出现。
    expect(hook).not.toContain("classList.add('is-hidden')");
    expect(hook).toContain("classList.toggle('is-active'");
    expect(hook).toContain('new ResizeObserver');
    expect(motion).toContain('radial-gradient(');
    expect(motion).toContain('.pub-nav-link.is-active');
  });

  it('卡片聚光 + 数字计数，且覆盖接口数据异步渲染的卡片', () => {
    expect(page).toContain('data-spotlight=""');
    expect(page).toContain('data-count=');
    expect(hook).toContain('const countUp');
    expect(hook).toContain('node.textContent = String(Math.round(target * eased))');
    expect(motion).toContain('--spot-x');
    expect(motion).toContain('font-variant-numeric: tabular-nums');
    // 卡片 / 统计数字在 effect 首次执行时还不存在：聚光用事件委托，
    // 计数用 MutationObserver 等数据就绪后注册，拿到即断开。
    expect(hook).toContain("closest('[data-spotlight]')");
    expect(hook).toContain("root.addEventListener('pointermove', delegatedSpot");
    expect(hook).toContain('new MutationObserver(ensureCounters)');
    expect(hook).toContain('mutationObserver?.disconnect()');
  });

  it('锚点滚动用自实现 expo-out，并让位给用户输入', () => {
    expect(hook).toContain('export function scrollToSection');
    expect(hook).toContain('1 - Math.pow(2, -10 * p)');
    expect(hook).toContain("window.addEventListener('wheel', release");
    expect(hook).toContain("window.addEventListener('touchstart', release");
    expect(page).toContain('scrollToSection(item.id)');
  });
});

describe('V2.4.38 · 性能与可访问性不退化', () => {
  it('零常驻 rAF 循环，卸载时清理监听 / observer / 定时器', () => {
    expect(hook).not.toContain('setInterval');
    expect(hook).not.toContain('function loop(');
    for (const token of [
      'counterObserver?.disconnect()',
      'resizeObserver?.disconnect()',
      'window.clearTimeout(titleTimer)',
      "root.classList.remove('is-motion-ready')",
    ]) {
      expect(hook).toContain(token);
    }
  });

  it('首屏标题有 900ms 超时兜底，任何异常都会落到可见终态', () => {
    expect(hook).toContain('window.setTimeout(show, 900)');
    expect(hook).toContain("classList.add('is-title-in')");
  });

  it('鼠标交互只在桌面非触屏下注册，触屏零监听', () => {
    expect(hook).toContain("matchMedia('(pointer: coarse)')");
    expect(hook).toContain('navigator.maxTouchPoints');
    expect(hook).toContain("matchMedia('(min-width: 901px)')");
    expect(hook).toContain('if (pointerEnabled)');
    // 刻意不用 hover:hover / pointer:fine 硬门控：无头浏览器与远程桌面会误判为
    // false，导致真实桌面用户拿不到任何指针交互。
    expect(hook).not.toContain("matchMedia('(hover: hover) and (pointer: fine)')");
  });

  it('reduced-motion 全量降级，隐藏态一律由 is-motion-ready 门控', () => {
    expect(hook).toContain('if (motion) root.classList.add(\'is-motion-ready\')');
    expect(motion).toContain('@media (prefers-reduced-motion: reduce)');
    expect(motion).toContain('transform: none !important');
    expect(motion).toContain('clip-path: none !important');
    expect(motion).toContain('animation: none !important');
    // 所有隐藏 transform 都必须带 is-motion-ready 前缀
    const hidden = motion.match(/[^{}]*\{[^{}]*translate3d\(0, 108%[^{}]*\}/g) ?? [];
    for (const block of hidden) expect(block).toContain('.pub.is-motion-ready');
  });

  it('首屏内容不使用 opacity 做入场或视差（避免 CTA 隐形重演）', () => {
    const introBlocks = motion.match(/\.pub\.is-motion-ready \.pub-intro[^{]*\{[^{}]*\}/g) ?? [];
    for (const block of introBlocks) expect(block).not.toContain('opacity');
    expect(page).toContain('aria-label="大同科创 共享中心"');
    expect(page).toContain('className="pub-skip"');
  });

  it('原有内容、数据链路、AI 助手与备案信息全部保留', () => {
    for (const text of [
      'publicApi', '.overview()', '<AiAssistant />', 'function LabPhotoCard',
      '近期可报名', '实验室', '成果', '如何预约', '开展情况', '安全提示',
      '天下大同 · 人人为公', '蜀ICP备15006431号-2',
      '厚德明理 · 励志笃行 · 情智并育 · 慧行天下',
    ]) {
      expect(page, `丢失原文：${text}`).toContain(text);
    }
    expect((page.match(/data-reveal/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect((page.match(/<HomeNavLinks \/>/g) ?? []).length).toBe(2);
  });
});
