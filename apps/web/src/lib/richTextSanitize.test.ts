/**
 * V2.6.5 · 富文本白名单清洗器契约测试
 *
 * 这些断言回答的是「用户从别处粘一段 HTML 进来，存进数据库的会不会出事」：
 *  - script / style / iframe 连内容一起丢，on* 与 style 属性一律剥离；
 *  - 基本排版（加粗、斜体、列表、引用、标题、链接、图片）保留；
 *  - 危险协议（javascript: / data: / //外链）一律不给进 a[href] 与 img[src]；
 *  - 输出永远是 HTML 字符串，标签闭合、属性双引号。
 */
import { describe, expect, it } from 'vitest';
import {
  isSafeHref,
  isSafeImageSrc,
  sanitizeRichTextHtml,
  sanitizeRichTextHtmlForStore,
} from './richTextSanitize';

describe('粘贴清洗', () => {
  it('script / style 连内容一起丢掉，不留残渣', () => {
    const out = sanitizeRichTextHtml(
      '<p>正文</p><script>alert(1)</script><style>body{color:red}</style>',
    );
    expect(out).toBe('<p>正文</p>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('style');
    expect(out).not.toContain('alert');
  });

  it('iframe / object / noscript / textarea 同样丢弃', () => {
    const out = sanitizeRichTextHtml(
      '<p>前</p><iframe src="https://evil.example"></iframe>' +
        '<object data="x.swf"></object><noscript>fallback</noscript>' +
        '<textarea>secret</textarea><p>后</p>',
    );
    expect(out).toBe('<p>前</p><p>后</p>');
  });

  it('on* 事件属性与 style 内联样式被剥掉，文字与基本格式留下', () => {
    const out = sanitizeRichTextHtml(
      '<p onclick="steal()" style="color:red" onmouseover="x()">粗<strong>加粗</strong>' +
        '<em>斜体</em></p>',
    );
    expect(out).toBe('<p>粗<strong>加粗</strong><em>斜体</em></p>');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('onmouseover');
    expect(out).not.toContain('style=');
  });

  it('外部网页的冗余包装标签被拆掉，内容不丢', () => {
    const out = sanitizeRichTextHtml(
      '<div class="x"><span style="font-size:12px">正文</span></div>',
    );
    expect(out).toBe('正文');
  });

  it('注释与声明被丢弃', () => {
    const out = sanitizeRichTextHtml('<!-- secret --><!DOCTYPE html><p>正文</p>');
    expect(out).toBe('<p>正文</p>');
  });
});

describe('排版保留', () => {
  it('标题、列表、引用、分割线、代码原样保留', () => {
    const out = sanitizeRichTextHtml(
      '<h2>二级</h2><h3>三级</h3><h4>四级</h4>' +
        '<ul><li>一</li></ul><ol><li>二</li></ol>' +
        '<blockquote><p>引用</p></blockquote><hr /><pre><code>x</code></pre>',
    );
    expect(out).toContain('<h2>二级</h2>');
    expect(out).toContain('<h3>三级</h3>');
    expect(out).toContain('<h4>四级</h4>');
    expect(out).toContain('<ul><li>一</li></ul>');
    expect(out).toContain('<ol><li>二</li></ol>');
    expect(out).toContain('<blockquote><p>引用</p></blockquote>');
    expect(out).toContain('<hr>');
    expect(out).toContain('<pre><code>x</code></pre>');
  });

  it('b / i / strike 等旧写法归一到 strong / em / s', () => {
    const out = sanitizeRichTextHtml('<p><b>粗</b><i>斜</i><del>删</del></p>');
    expect(out).toBe('<p><strong>粗</strong><em>斜</em><s>删</s></p>');
  });

  it('p 上的 rich-caption 类名保留（与后端 allowedClasses 一致），其它类名丢掉', () => {
    expect(sanitizeRichTextHtml('<p class="rich-caption">说明</p>')).toBe(
      '<p class="rich-caption">说明</p>',
    );
    expect(sanitizeRichTextHtml('<p class="evil other">说明</p>')).toBe('<p>说明</p>');
  });

  it('未被白名单收录的属性一律丢弃', () => {
    const out = sanitizeRichTextHtml(
      '<a href="https://a.example" target="_blank" rel="opener" title="t" data-x="1">链接</a>',
    );
    expect(out).toBe(
      '<a href="https://a.example" rel="noopener noreferrer" target="_blank">链接</a>',
    );
    expect(out).not.toContain('data-x');
    expect(out).not.toContain('title=');
  });
});

describe('危险协议', () => {
  it('a[href] 只放行 http(s) / mailto / 站内路径', () => {
    expect(sanitizeRichTextHtml('<a href="https://a.example">x</a>')).toContain(
      'href="https://a.example"',
    );
    expect(sanitizeRichTextHtml('<a href="mailto:a@b.com">x</a>')).toContain(
      'href="mailto:a@b.com"',
    );
    expect(sanitizeRichTextHtml('<a href="/showcases/1">x</a>')).toContain('href="/showcases/1"');
    expect(sanitizeRichTextHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('href');
    expect(sanitizeRichTextHtml('<a href="data:text/html,<script>">x</a>')).not.toContain('href');
    expect(sanitizeRichTextHtml('<a href="//evil.example">x</a>')).not.toContain('href');
  });

  it('img[src] 只放行 http(s) / 站内路径，非法图片整张丢掉', () => {
    expect(sanitizeRichTextHtml('<img src="/gallery/a.webp" alt="图">')).toBe(
      '<img src="/gallery/a.webp" alt="图">',
    );
    expect(sanitizeRichTextHtml('<img src="javascript:alert(1)">')).toBe('');
    expect(sanitizeRichTextHtml('<img src="data:image/svg+xml;base64,AAA">')).toBe('');
    expect(sanitizeRichTextHtml('<img src="//evil.example/a.png">')).toBe('');
  });

  it('isSafeHref / isSafeImageSrc 的判定口径与清洗器一致', () => {
    expect(isSafeHref('https://a.example')).toBe(true);
    expect(isSafeHref('/x')).toBe(true);
    expect(isSafeHref('mailto:a@b.com')).toBe(true);
    expect(isSafeHref('javascript:alert(1)')).toBe(false);
    expect(isSafeHref('//evil.example')).toBe(false);
    expect(isSafeImageSrc('mailto:a@b.com')).toBe(false);
    expect(isSafeImageSrc('/api/v1/uploads/x')).toBe(true);
  });
});

describe('输出格式', () => {
  it('返回的是 HTML 字符串，标签闭合、属性带双引号', () => {
    const out = sanitizeRichTextHtml('<p class=rich-caption>说明</p>');
    expect(typeof out).toBe('string');
    expect(out).toBe('<p class="rich-caption">说明</p>');
  });

  it('未闭合标签会被补齐', () => {
    expect(sanitizeRichTextHtml('<p>没关')).toBe('<p>没关</p>');
    expect(sanitizeRichTextHtml('<ul><li>a</ul>')).toBe('<ul><li>a</li></ul>');
  });

  it('空白输入返回空字符串', () => {
    expect(sanitizeRichTextHtml('')).toBe('');
    expect(sanitizeRichTextHtml('   ')).toBe('');
  });

  it('文本里的裸 < 会被转义，不会重新变成标签', () => {
    const out = sanitizeRichTextHtml('<p>1 < 2 & 3 > 2</p>');
    expect(out).toBe('<p>1 &lt; 2 &amp; 3 > 2</p>');
  });

  it('已有实体不被二次转义', () => {
    expect(sanitizeRichTextHtml('<p>a &amp; b &lt; c</p>')).toBe('<p>a &amp; b &lt; c</p>');
  });

  it('入库前会按长度截断（与后端 60000 字上限对齐）', () => {
    const long = `<p>${'字'.repeat(100)}</p>`;
    expect(sanitizeRichTextHtmlForStore(long, 20)).toHaveLength(20);
  });
});
