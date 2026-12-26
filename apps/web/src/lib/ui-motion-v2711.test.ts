/**
 * V2.7.11 · 首页动效与板块编排契约
 *
 * 锁定本轮五项改动：
 *  1) 开屏恢复前置描边勾勒，只把结尾「移动」改成 opacity 淡出（不删前置）；
 *  2) 底部深色跑马灯突破 .pub-main 的 max-width，真正铺满整个视口；
 *  3) 「已开展活动」归入透视组，「近期可报名」移到透视组之前、实验室之后；
 *  4) 页头 / 页脚滚动标语 hover 时不停（删除 animation-play-state: paused）；
 *  5) 跑马灯保持两组成员一致 + -50% + linear infinite 的无缝循环。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const indexHtml = read('../../index.html');
const heroIntro = read('../components/HeroIntro.tsx');
const motion = read('../styles/home-motion.css');
const dark = read('../styles/home-dark.css');
const archive = read('../styles/home-archive.css');
const page = read('../pages/PublicHomePage.tsx');

describe('V2.7.11 · 开屏恢复前置描边 + 结尾淡出', () => {
  it('恢复描边动画：dasharray / dashoffset / boot-draw / 分组延迟都在', () => {
    expect(indexHtml).toContain('stroke-dasharray: 900');
    expect(indexHtml).toContain('stroke-dashoffset: 900');
    expect(indexHtml).toContain('@keyframes boot-draw');
    expect(indexHtml).toContain('animation-delay: calc(var(--g, 0) * 150ms)');
  });

  it('结尾不再爆散 / clip 擦除 / 缩放位移，改成 opacity 淡出', () => {
    expect(indexHtml).toContain('@keyframes boot-fade-out');
    expect(indexHtml).not.toContain('@keyframes boot-burst');
    expect(indexHtml).not.toContain('@keyframes boot-mark-away');
    expect(indexHtml).not.toContain('clip-path: inset(0 0 100% 0)');
  });

  it('React 兜底时长与新时间线对齐（2.7s）', () => {
    expect(heroIntro).toContain('TOTAL_MS = 2700');
  });
});

describe('V2.7.11 · 底部条铺满视口', () => {
  it('用 100vw + 负 margin 突破容器，同时保持水平不倾斜', () => {
    const block = motion.slice(motion.indexOf('.pub-marquee {'), motion.indexOf('.pub-marquee-drift'));
    expect(block).toContain('width: 100vw');
    expect(block).toContain('margin-inline: calc(50% - 50vw)');
    expect(block).not.toContain('rotate(');
  });
});

describe('V2.7.11 · 板块顺序重排', () => {
  const pos = (s: string) => page.indexOf(s);

  it('近期可报名位于实验室之后、透视组之前', () => {
    expect(pos('id="pub-labs"')).toBeLessThan(pos('id="pub-courses"'));
    expect(pos('id="pub-courses"')).toBeLessThan(pos('id="pub-about"'));
  });

  it('已开展活动归入透视组（在 pub-about section 内）', () => {
    const aboutStart = pos('id="pub-about"');
    const aboutEnd = page.indexOf('</section>', aboutStart);
    const record = pos('已开展活动');
    expect(record).toBeGreaterThan(aboutStart);
    expect(record).toBeLessThan(aboutEnd);
  });

  it('统计区透明坐进透视纸面（V2.7.12 去掉实底），仍盖在 scene 之上', () => {
    const block = read('../styles/record-paper.css');
    const seg = block.slice(block.indexOf('.pub.pub .pub-chamber .pub-record {'));
    expect(seg.slice(0, seg.indexOf('}'))).toContain('background: transparent');
    expect(seg.slice(0, seg.indexOf('}'))).toContain('z-index: 2');
  });
});

describe('V2.7.11 · 滚动标语 hover 不停', () => {
  it('三处 marquee 的 hover 暂停规则全部移除', () => {
    expect(motion).not.toContain('.pub-marquee:hover .pub-marquee-track');
    expect(dark).not.toContain('.pub-footer-marquee:hover .pub-footer-marquee-track');
    expect(archive).not.toContain('.pub-footer-marquee:hover .pub-footer-marquee-track');
    expect(motion + dark + archive).not.toContain('animation-play-state: paused');
  });
});

describe('V2.7.11 · 无缝循环', () => {
  it('跑马灯两组内容同源、轨道匀速无限、-50% 位移接帧', () => {
    expect(page).toContain('[0, 1].map((copy) =>');
    const trackBlock = motion.slice(motion.indexOf('.pub-marquee-track {'), motion.indexOf('.pub-marquee:hover') >= 0 ? motion.indexOf('.pub-marquee:hover') : motion.indexOf('.pub-marquee-group'));
    expect(trackBlock).toContain('linear infinite');
    expect(motion).toContain('translate3d(-50%, 0, 0)');
  });
});
