/**
 * V2.6.5 · 报告章节富文本的纯逻辑
 *
 * 覆盖三件事：
 *  1. HTML → 纯文本摘要（列表里显示的那一行）；
 *  2. 富文本章节与纯文本章节的区分（历史数据不能被当 HTML 渲染）；
 *  3. 渲染组件在渲染前必须清洗 —— 不清洗就是把 XSS 判断甩给调用点。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { richTextToPlainText, sectionPreview } from './report-section';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('HTML → 纯文本摘要', () => {
  it('去掉标签，保留文字', () => {
    expect(richTextToPlainText('<p>实验很顺利</p>')).toBe('实验很顺利');
  });

  it('段落之间用空格分开，不粘成一坨', () => {
    expect(richTextToPlainText('<p>第一段</p><p>第二段</p>')).toBe('第一段 第二段');
  });

  it('列表项换行也算分隔', () => {
    expect(richTextToPlainText('<ul><li>甲</li><li>乙</li></ul>')).toBe('甲 乙');
  });

  it('解码常见的 HTML 实体', () => {
    expect(richTextToPlainText('<p>a &amp; b &lt;c&gt;</p>')).toBe('a & b <c>');
  });

  it('空输入返回空串', () => {
    expect(richTextToPlainText('')).toBe('');
    expect(richTextToPlainText(null)).toBe('');
    expect(richTextToPlainText(undefined)).toBe('');
  });
});

describe('章节摘要', () => {
  it('纯文本章节直接截断', () => {
    expect(sectionPreview({ body: '很短的一段', is_html: false })).toBe('很短的一段');
  });

  it('富文本章节先转纯文本，不把标签露给用户', () => {
    const out = sectionPreview({
      body: '<p>实验很顺利，<strong>结论清晰</strong></p>',
      is_html: true,
    });
    expect(out).toBe('实验很顺利，结论清晰');
    expect(out).not.toContain('<');
  });

  it('超长时截断并加省略号', () => {
    const out = sectionPreview({ body: '一'.repeat(80), is_html: false }, 10);
    expect(out.length).toBe(11);
    expect(out.endsWith('…')).toBe(true);
  });

  it('空章节返回空串（不显示「undefined」）', () => {
    expect(sectionPreview({ body: null, is_html: true })).toBe('');
  });
});

describe('富文本渲染组件', () => {
  const view = read('../components/RichTextView.tsx');

  it('渲染前必须过白名单清洗', () => {
    expect(view).toContain('sanitizeRichTextHtml');
  });

  it('清洗与编辑器导出用的是同一个清洗器', () => {
    const editor = read('../components/RichTextEditor.tsx');
    expect(view).toContain("from '../lib/richTextSanitize'");
    expect(editor).toContain("from '../lib/richTextSanitize'");
  });
});

describe('报告视图：章节要渲染出来', () => {
  it('完整报告里出现自定义章节区块', () => {
    const reportView = read('../pages/v2/ReportView.tsx');
    expect(reportView).toContain('v2-report-sections');
    expect(reportView).toContain('RichTextView');
    // 富文本章节与纯文本章节要分开渲染
    expect(reportView).toContain('sec.is_html');
  });
});

describe('报告面板：编辑与预览', () => {
  const panel = read('../pages/v2/hub/ReportPanel.tsx');

  it('编辑弹窗提供富文本 / 纯文本切换', () => {
    expect(panel).toContain('RichTextEditor');
    expect(panel).toContain('富文本');
    expect(panel).toContain('纯文本');
  });

  it('保存时带上 is_html 标记', () => {
    expect(panel).toContain('is_html: editing.isHtml');
  });

  it('列表摘要用纯文本转换，不直接塞 HTML', () => {
    expect(panel).toContain('sectionPreview(s)');
  });
});
