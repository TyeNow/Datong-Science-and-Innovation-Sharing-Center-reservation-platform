import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * 暗色模式 · 工作台反相面板 / 彩色徽章前景色契约
 *
 * 背景：工作台的头部、警告徽章、热力格最高档、PWA 安装条都用「反相」配色
 * （亮色深底浅字、暗色浅底深字）。这些位置的文字曾写死 #fff 或半透明白，
 * 暗色下变成浅底白字——与历史反馈的「暗色教程看不清」是同一类遗漏。
 * 这里锁定它们的前景统一走 --rp-bg / --accent-on（亮浅、暗深）。
 */

const app = readFileSync('src/styles/app.css', 'utf8');
const consolePaper = readFileSync('src/styles/console-paper.css', 'utf8');
const recordPaper = readFileSync('src/styles/record-paper.css', 'utf8');
const homeArchive = readFileSync('src/styles/home-archive.css', 'utf8');

function block(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return '';
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open, close);
}

describe('暗色模式 · 工作台 AI 面板前景色', () => {
  it('头部是反相面板：背景走 --accent，标题走自适应的 --rp-bg', () => {
    const head = block(app, '.ai-panel-head');
    expect(head).toMatch(/background:\s*var\(--accent/);
    expect(head).toMatch(/color:\s*var\(--rp-bg\)/);
  });

  it('「新对话」按钮不再写死 #fff，前景跟随 --accent-on', () => {
    const chat = block(app, '.ai-new-chat');
    expect(chat).toMatch(/color:\s*var\(--accent-on,/);
    expect(chat).not.toMatch(/color:\s*#fff/);
  });

  it('关闭按钮同样跟随 --accent-on', () => {
    const close = block(app, '.ai-close');
    expect(close).toMatch(/color:\s*var\(--accent-on,/);
    expect(close).not.toMatch(/color:\s*#fff/);
  });

  it('--accent-on 映射到 --rp-bg，暗色下 --rp-bg 为深色（纸底墨字）', () => {
    expect(consolePaper).toMatch(/--accent-on:\s*var\(--rp-bg\)/);
    const dark = recordPaper.slice(recordPaper.indexOf("html[data-theme='dark']"));
    expect(dark).toMatch(/--rp-bg:\s*#1a1d1b/);
  });

  it('首页版 AI 按钮仍用自适应 --fg，未被本次改动波及', () => {
    const pub = block(homeArchive, '.pub .ai-new-chat');
    expect(pub).toMatch(/color:\s*var\(--fg\)/);
  });
});

describe('暗色模式 · 彩色徽章与反相条前景色', () => {
  it('警告徽章（安全提示 / 导航计数）不再写死白字', () => {
    for (const selector of ['.safety-note-icon', '.nav-count']) {
      const b = block(app, selector);
      expect(b, selector).toMatch(/background:\s*var\(--rp-warn\)/);
      expect(b, selector).toMatch(/color:\s*var\(--rp-bg\)/);
      expect(b, selector).not.toMatch(/color:\s*#fff/);
    }
  });

  it('热力格最高档的 strong 继承反相前景，不覆盖成白字', () => {
    const cell = block(app, '.suite-heat-cell--4');
    expect(cell).toMatch(/color:\s*var\(--rp-bg\)/);
    expect(block(app, '.suite-heat-cell--4 strong')).toMatch(/color:\s*var\(--rp-bg\)/);
  });

  it('PWA 安装条是反相面板：文字与按钮前景都走 --rp-bg', () => {
    const install = block(app, '.pwa-install');
    expect(install).toMatch(/background:\s*var\(--rp-ink\)/);
    expect(install).toMatch(/color:\s*var\(--rp-bg\)/);
    expect(block(app, '.pwa-install .meta')).toMatch(/color:\s*color-mix\(in srgb, var\(--rp-bg\)/);
    const btn = block(app, '.pwa-update-btn');
    expect(btn).toMatch(/color:\s*var\(--rp-bg\)/);
    expect(btn).not.toMatch(/color:\s*#fff/);
    expect(btn).not.toMatch(/rgba\(255, 255, 255/);
  });

  it('工作台源码中反相选择器里不再残留固定白字', () => {
    const selectors = [
      '.ai-new-chat', '.ai-close', '.safety-note-icon',
      '.nav-count', '.suite-heat-cell--4 strong', '.pwa-update-btn',
    ];
    for (const selector of selectors) {
      expect(block(app, selector), selector).not.toMatch(/color:\s*(?:#fff|white|rgba\(255, ?255, ?255)/);
    }
  });
});
