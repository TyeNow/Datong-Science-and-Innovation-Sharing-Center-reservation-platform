/**
 * V2.7.12 · 开展情况融入透视场景 + 统计横向排列契约
 *
 * 锁定本轮改动：
 *  1) 「开展情况」去掉上一轮的全宽实底 / 顶部横线 / 负 margin，
 *     透明地坐进 pub-chamber 的纸面场景，像 ABOUT / WORK 一样共享透视；
 *  2) 三个统计从 180–260px 的竖向厚方块改成横向数据带
 *     （数字与标签横向并排、竖线分隔、背景透明）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const css = read('../styles/record-paper.css');

/** 取某个选择器规则块的声明体（到第一个 } 为止） */
function rule(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) return '';
  return css.slice(start, css.indexOf('}', start));
}

describe('V2.7.12 · 开展情况坐进透视纸面', () => {
  const record = rule('.pub.pub .pub-chamber .pub-record {');

  it('去掉全宽实底、顶部横线与吃 padding 的负 margin', () => {
    expect(record).toContain('background: transparent');
    expect(record).not.toContain('border-top: 1px solid');
    expect(record).not.toContain('margin-bottom: calc(-1');
    expect(record).not.toContain('background: var(--rp-bg)');
  });

  it('仍在 scene(z=0) / sheet 之上，收窄到与 ABOUT 同一条对齐线', () => {
    expect(record).toContain('z-index: 2');
    expect(record).toMatch(/width: min\(100% - 36px, 46rem\)/);
    expect(record).toContain('margin-inline: auto');
  });
});

describe('V2.7.12 · 统计横向排列', () => {
  it('stats 用横向细线数据带，去掉斜纹方块外框', () => {
    const stats = rule('.pub.pub .pub-record .pub-stats {');
    expect(stats).toContain('grid-template-columns: repeat(3, 1fr)');
    expect(stats).toContain('border-block: 1px solid');
    expect(stats).not.toContain('repeating-linear-gradient');
  });

  it('每个统计由竖向厚方块改为横向数字 + 标签', () => {
    const cell = rule('.pub.pub .pub-record .pub-stats > div {');
    expect(cell).toContain('flex-direction: row');
    expect(cell).toContain('align-items: baseline');
    expect(cell).toContain('min-height: 0');
    expect(cell).toContain('background: transparent');
    expect(cell).not.toContain('min-height: clamp(180px');
  });

  it('数字缩小以适配横向单行，首列无左分隔线', () => {
    const strong = rule('.pub.pub .pub-record .pub-stats strong {');
    expect(strong).toMatch(/font-size: clamp\(38px, 4\.4vw, 64px\)/);
    expect(rule('.pub.pub .pub-record .pub-stats span {')).toContain('white-space: nowrap');
    expect(css).toContain('.pub.pub .pub-record .pub-stats > div:first-child');
  });
});
