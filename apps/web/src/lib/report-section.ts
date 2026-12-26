/**
 * V2.6.5 · 报告章节的富文本处理
 *
 * 章节现在有两种形态：
 *  · 纯文本 —— 历史数据（is_html 为 false），原样渲染；
 *  · 富文本 —— 新写的（is_html 为 true），body 是经白名单清洗过的 HTML。
 *
 * 列表里要显示一行摘要，但摘要是纯文字（不能把 HTML 塞进 meta 行里）。
 * 所以这里需要一个「HTML → 纯文本摘要」的转换。
 *
 * 抽到 lib 是为了能单独测 —— 摘要逻辑出错的后果是列表里出现
 * 「<p>实验很顺利</p>」这种原始标签，界面上很难看。
 */

/** 去掉标签与多余空白，得到一段纯文本。 */
export function richTextToPlainText(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|h2|h3|h4|li|blockquote|pre)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** 章节列表里的一行摘要：纯文本直接截断，富文本先转纯文本再截断。 */
export function sectionPreview(
  row: { body?: string | null; is_html?: boolean | null },
  maxLength = 50,
): string {
  const raw = row.body ?? '';
  const text = row.is_html ? richTextToPlainText(raw) : raw.trim();
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
