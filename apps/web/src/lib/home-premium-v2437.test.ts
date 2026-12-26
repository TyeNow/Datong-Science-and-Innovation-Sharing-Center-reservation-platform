/**
 * V2.4.37 · 对外首页高端化（前端侧契约）
 *
 * 这次改动的边界比功能本身更重要，所以这组断言主要锁「不越界」：
 *  1. 作用域：新样式只允许命中 .pub 首页，绝不外溢到后台 / 登录 / 成果详情；
 *  2. 性能：零新增网络请求、零新增依赖、零常驻 rAF 循环；
 *  3. 可访问性：skip link、装饰层 aria-hidden、reduced-motion 全量降级、
 *     JS 异常时内容仍 100% 可见（隐藏必须等 is-reveal-ready）；
 *  4. 内容不丢：原有分区、文案、备案号、AI 助手、实验室图片卡片全部保留。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const css = read('../styles/home-premium.css');
const page = read('../pages/PublicHomePage.tsx');
const hook = read('../hooks/useHomeMotion.ts');
const main = read('../main.tsx');
const pkg = read('../../package.json');

describe('首页高端化 · 作用域与加载性能', () => {
  it('新样式紧跟 app.css 之后引入，保证覆盖顺序稳定', () => {
    const appAt = main.indexOf("import './styles/app.css'");
    const premiumAt = main.indexOf("import './styles/home-premium.css'");
    expect(appAt).toBeGreaterThan(-1);
    expect(premiumAt).toBeGreaterThan(appAt);
  });

  it('顶层选择器全部以 .pub 开头，不触碰任何其它页面', () => {
    const selectors = css
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('.') || line.startsWith('#') || line.startsWith('body'))
      // 只取真正的选择器行，排除规则体内的声明
      .filter((line) => line.includes('{') || line.endsWith(','));
    expect(selectors.length).toBeGreaterThan(60);
    for (const selector of selectors) {
      expect(selector, `越界选择器：${selector}`).toContain('.pub');
    }
  });

  it('零额外网络请求：无 @import、无外链字体、不再请求校门水印图', () => {
    expect(css).not.toContain('@import');
    expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(css).not.toMatch(/url\(\s*['"]?\s*https?:/);
    expect(css).not.toMatch(/url\(\s*['"]?\s*\/brand/);
    expect(css).not.toContain('@font-face');
  });

  it('不引入任何动画库 / 新依赖', () => {
    for (const lib of ['framer-motion', 'gsap', 'aos', 'lottie', 'animejs']) {
      expect(pkg).not.toContain(lib);
      expect(page).not.toContain(lib);
    }
  });

  it('用 overflow-x: clip 容纳 full-bleed 首屏，而不是会破坏 sticky 的 hidden', () => {
    expect(css).toContain('overflow-x: clip');
    expect(css).not.toContain('overflow-x: hidden');
    expect(css).toContain('margin-inline: calc(50% - 50vw)');
  });
});

describe('首页高端化 · 动效与可访问性', () => {
  it('no-preference 与 reduce 两段降级都在，减速曲线克制无弹跳', () => {
    expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('cubic-bezier(0.16, 1, 0.3, 1)');
    expect(css).not.toMatch(/cubic-bezier\([^)]*,\s*[2-9]/);
  });

  it('首屏入场动画只做位移、不含 opacity，动画未播完时 CTA 也不会隐形', () => {
    const rise = css.slice(css.indexOf('@keyframes pub-rise'), css.indexOf('@keyframes pub-fade'));
    expect(rise).toContain('transform: translateY(22px)');
    expect(rise).not.toContain('opacity');
    // 错峰总时长必须控制在 1 秒内，首屏第一眼就能点到按钮
    expect(css).toContain('animation: pub-rise 560ms');
    expect(css).toContain('animation-delay: 250ms');
  });

  it('内容默认可见：隐藏只在 JS 加 is-reveal-ready 之后才成立', () => {
    expect(css).toContain('.pub.is-reveal-ready [data-reveal]');
    expect(css).toContain('.pub.is-reveal-ready [data-reveal].is-visible');
    // 不能出现不加 is-reveal-ready 就把 [data-reveal] 设为 opacity: 0 的规则
    const blocks = css.match(/[^{}]+\{[^{}]*opacity:\s*0[^{}]*\}/g) ?? [];
    const revealBlocks = blocks.filter((block) => block.includes('[data-reveal]'));
    expect(revealBlocks.length).toBeGreaterThan(0);
    for (const block of revealBlocks) {
      expect(block).toContain('is-reveal-ready');
    }
  });

  it('reduce 分支强制把所有待揭示区块恢复可见', () => {
    const reduceBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduceBlock).toContain('opacity: 1 !important');
    expect(reduceBlock).toContain('transform: none !important');
    expect(reduceBlock).toContain('animation: none !important');
  });

  it('hook 用 passive 监听 + rAF 合帧，卸载时完整清理', () => {
    expect(hook).toContain("{ passive: true }");
    expect(hook).toContain('window.requestAnimationFrame(paint)');
    expect(hook).toContain('window.cancelAnimationFrame(frame)');
    expect(hook).toContain("window.removeEventListener('scroll', onScroll)");
    expect(hook).toContain("window.removeEventListener('resize', onStageResize)");
    expect(hook).toContain('observer?.disconnect()');
    expect(hook).not.toContain('setInterval');
  });

  it('瞬间跳跃有兜底扫描，跨过的区块不会永久停在 opacity:0', () => {
    // 锚点跳转 / 拖滚动条 / 刷新恢复位置时，IntersectionObserver 可能完全不回调
    expect(hook).toContain('window.innerHeight * 0.9');
    expect(hook).toContain('Math.abs(y - lastY)');
    expect(hook).toContain('const sweep = () =>');
    expect(hook).toContain('pending = pending.filter');
  });

  it('hook 尊重减少动态效果，且首屏区块同步点亮避免首帧闪白', () => {
    expect(hook).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(hook).toContain('const fold = window.innerHeight * 0.94');
    expect(hook).toContain('getBoundingClientRect().top >= fold');
    expect(hook).toContain("classList.add('is-visible')");
    expect(hook).toContain("root.classList.add('is-reveal-ready')");
  });

  it('有跳转正文链接、装饰层不进可访问性树、焦点环在深浅底色都反相', () => {
    expect(page).toContain('className="pub-skip"');
    expect(page).toContain('href="#pub-main"');
    expect(page).toContain('className="pub-stage-art" aria-hidden="true"');
    expect(css).toContain('--pub-focus: var(--ink-accent)');
    expect(css).toContain('.pub :focus-visible');
  });

  it('锚点滚动尊重减少动态效果，正常时走 expo-out 缓动', () => {
    // V2.4.38：锚点滚动从页面里的 scrollIntoView 上移到 hook 的 scrollToSection，
    // 用自实现 expo-out 接管手感；reduce 分支仍退回瞬时跳转。
    expect(page).toContain('scrollToSection');
    expect(hook).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(hook).toContain("behavior: 'auto'");
    expect(hook).toContain('Math.pow(2, -10 * p)');
  });
});

describe('首页高端化 · 内容与结构不丢失', () => {
  it('原有内容分区、文案与备案信息全部保留', () => {
    for (const text of [
      '大同科创共享中心预约平台',
      '成都市第二十中学校 · 高中教育技术保障中心',
      '天下大同 · 人人为公',
      'CHENGDU NO.20 MIDDLE SCHOOL',
      '近期可报名',
      '实验室',
      '成果',
      '如何预约',
      '开展情况',
      '安全提示',
      '蜀ICP备15006431号-2',
      '厚德明理 · 励志笃行 · 情智并育 · 慧行天下',
    ]) {
      expect(page, `丢失原文：${text}`).toContain(text);
    }
  });

  it('h1 仍读作「大同科创共享中心」，V2.4.38 起拆成逐字符 span 做行遮罩升起', () => {
    // 字符拆分后屏幕阅读器改读 aria-label，避免逐字朗读
    expect(page).toContain('aria-label="大同科创 共享中心"');
    expect(page).toContain("['大同科创', '共享中心'] as const");
    expect(page).toContain('data-split-title');
    expect(page).toContain('className="pub-char"');
    expect(page).toContain('aria-hidden="true"');
  });

  it('原有数据链路、AI 助手与实验室实拍卡片未改动', () => {
    expect(page).toContain('publicApi');
    expect(page).toContain('.overview()');
    expect(page).toContain('<AiAssistant />');
    expect(page).toContain('function LabPhotoCard');
    expect(page).toContain('pub-lab-photo');
    expect(page).toContain('pub-lab-tags');
  });

  it('四个锚点 id 与四项导航一一对应', () => {
    for (const id of ['pub-courses', 'pub-labs', 'pub-showcases', 'pub-steps']) {
      expect(page).toContain(`id="${id}"`);
      expect(page).toContain(`{ id: '${id}'`);
      expect(page).toContain(`href={\`#\${item.id}\`}`);
    }
  });

  it('桌面 / 移动端两套导航共用同一份链接，分节都带 data-reveal', () => {
    expect(page).toContain('aria-label="首页导航"');
    expect(page).toContain('aria-label="首页导航（移动端）"');
    expect((page.match(/<HomeNavLinks \/>/g) ?? []).length).toBe(2);
    expect((page.match(/data-reveal/g) ?? []).length).toBeGreaterThanOrEqual(6);
  });

  it('SCROLL 微标签给右下角常驻 AI 助手按钮留出安全距离', () => {
    const block = css.slice(css.indexOf('.pub-scroll-cue {'), css.indexOf('.pub-scroll-cue i'));
    expect(block).toContain('72px');
    expect(block).toContain('right: max(');
  });

  it('三个响应式断点齐全，移动端收起装饰与冗余信息', () => {
    for (const bp of ['@media (max-width: 900px)', '@media (max-width: 767px)', '@media (max-width: 480px)']) {
      expect(css).toContain(bp);
    }
    expect(css).toContain('.pub-nav {\n    display: none;');
    expect(css).toContain('grid-template-columns: 1fr');
  });
});
