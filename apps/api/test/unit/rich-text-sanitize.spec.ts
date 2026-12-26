/**
 * V2.6.5 · 富文本白名单清洗（服务端唯一实现）
 *
 * 这层是安全的最后一道：前端也洗，但前端可以被绕过（直接调接口），
 * 所以服务端必须自己再洗一遍。两处用同一个实现（common/utils/rich-text），
 * 避免出现「成果里的标签能过、报告章节里的过不了」的不一致。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanRichText, cleanRichTextForStore } from '../../src/common/utils/rich-text';

describe('富文本白名单清洗', () => {
  it('保留排版标签', () => {
    const html = '<p>正文</p><h2>小节</h2><h3>小节</h3><h4>小节</h4>';
    const out = cleanRichText(html);
    expect(out).toContain('<p>正文</p>');
    expect(out).toContain('<h2>小节</h2>');
    expect(out).toContain('<h3>小节</h3>');
    expect(out).toContain('<h4>小节</h4>');
  });

  it('保留列表、引用、强调与分隔线', () => {
    const html =
      '<ul><li>甲</li><li>乙</li></ul><ol><li>一</li></ol>' +
      '<blockquote>引用</blockquote><strong>粗</strong><em>斜</em><u>下划线</u><s>删除</s><hr>';
    const out = cleanRichText(html);
    expect(out).toContain('<ul>');
    expect(out).toContain('<ol>');
    expect(out).toContain('<blockquote>');
    expect(out).toContain('<strong>');
    expect(out).toContain('<em>');
    expect(out).toContain('<hr>');
  });

  it('剥掉 script 与 style', () => {
    const out = cleanRichText('<p>正文</p><script>alert(1)</script><style>body{}</style>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('alert');
    expect(out).not.toContain('style');
    expect(out).toContain('正文');
  });

  it('剥掉 on* 事件属性', () => {
    const out = cleanRichText('<p onclick="steal()">正文</p>');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('steal');
  });

  it('剥掉 style 属性', () => {
    const out = cleanRichText('<p style="position:fixed;top:0">正文</p>');
    expect(out).not.toContain('position');
    expect(out).toContain('正文');
  });

  it('链接只允许安全协议，并强制 rel', () => {
    const ok = cleanRichText('<a href="https://example.com">链接</a>');
    expect(ok).toContain('href="https://example.com"');
    expect(ok).toContain('rel="noopener noreferrer"');

    const bad = cleanRichText('<a href="javascript:alert(1)">链接</a>');
    expect(bad).not.toContain('javascript:');
  });

  it('站内相对路径是允许的', () => {
    const out = cleanRichText('<a href="/student/home">首页</a>');
    expect(out).toContain('/student/home');
  });

  it('图片只允许安全来源', () => {
    const ok = cleanRichText('<img src="/gallery/01.webp" alt="现场" />');
    expect(ok).toContain('/gallery/01.webp');

    const bad = cleanRichText('<img src="javascript:alert(1)" />');
    expect(bad).not.toContain('javascript:');
  });

  it('未知标签被剥掉，内容保留', () => {
    const out = cleanRichText('<marquee>滚动文字</marquee>');
    expect(out).not.toContain('marquee');
    expect(out).toContain('滚动文字');
  });

  it('iframe / object 被剥掉', () => {
    const out = cleanRichText('<iframe src="https://evil.example"></iframe><object></object>');
    expect(out).not.toContain('iframe');
    expect(out).not.toContain('object');
  });

  it('空值返回空串', () => {
    expect(cleanRichText(undefined)).toBe('');
    expect(cleanRichText(null)).toBe('');
    expect(cleanRichText('')).toBe('');
  });

  it('超长输入被截断到上限', () => {
    const long = `<p>${'字'.repeat(100000)}</p>`;
    const out = cleanRichTextForStore(long, 1000);
    expect(out.length).toBeLessThanOrEqual(1000);
  });
});


describe('两端同源', () => {
  /**
   * 后端与前端各有一份清洗器（部署结构决定不能跨包引源码），
   * 这两份必须逐字一致 —— 不一致就会出现
   * 「编辑器里看着没问题，存进去被后端剥掉了」这种查起来很费劲的问题。
   *
   * 比对方式：去掉注释与空行后逐行比对。
   * 注释可以各自写（讲的是各自上下文），但代码逻辑必须一样。
   */
  const strip = (src: string) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      // 两端的函数名不同（后端 cleanRichText / 前端 sanitizeRichTextHtml），
      // 比对前统一成同一个名字，只比逻辑不比命名。
      .replace(/cleanRichTextForStore/g, 'sanitizeRichTextHtmlForStore')
      .replace(/cleanRichText/g, 'sanitizeRichTextHtml')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');

  it('后端清洗器与前端清洗器的代码逐行一致', () => {
    const apiPath = join(__dirname, '..', '..', 'src', 'common', 'utils', 'rich-text.ts');
    const webPath = join(
      __dirname, '..', '..', '..', 'web', 'src', 'lib', 'richTextSanitize.ts',
    );
    const apiSrc = readFileSync(apiPath, 'utf8');
    const webSrc = readFileSync(webPath, 'utf8');
    expect(strip(apiSrc)).toBe(strip(webSrc));
  });
});
