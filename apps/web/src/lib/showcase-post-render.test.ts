import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * 富文本渲染收敛契约
 *
 * 只有 RichTextView 允许把 HTML 塞进 DOM（它先过白名单清洗器）。
 * 成果详情页曾直接渲染 body_html，只靠服务端清洗；历史数据或旁路写入
 * 一旦绕过服务端就会直达 DOM。这里锁定全站不再有第二处裸渲染。
 */

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      out.push(...listSourceFiles(p));
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

describe('富文本渲染统一走白名单清洗', () => {
  it('除 RichTextView 外，业务源码不再裸用 dangerouslySetInnerHTML', () => {
    const offenders = listSourceFiles('src').filter((p) => {
      if (p.endsWith('RichTextView.tsx')) return false;
      // 注释里会提到这个词（例如「前端不产生 dangerouslySetInnerHTML」），先剥掉注释再查真实调用
      const code = readFileSync(p, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      return code.includes('dangerouslySetInnerHTML');
    });
    expect(offenders).toEqual([]);
  });

  it('成果详情页正文走 RichTextView，不再自渲染', () => {
    const post = readFileSync('src/pages/ShowcasePostPage.tsx', 'utf8');
    expect(post).toContain('<RichTextView');
    expect(post).not.toContain('dangerouslySetInnerHTML');
  });

  it('RichTextView 渲染前确实调用白名单清洗器', () => {
    const view = readFileSync('src/components/RichTextView.tsx', 'utf8');
    expect(view).toMatch(/sanitizeRichTextHtml\(/);
  });
});
