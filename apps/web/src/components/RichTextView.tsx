import { useMemo } from 'react';
import { sanitizeRichTextHtml } from '../lib/richTextSanitize';

/**
 * V2.6.5 · 富文本只读渲染
 *
 * 为什么要单独一个组件，而不是各处直接 dangerouslySetInnerHTML：
 *  富文本内容来自用户输入，直接塞进 DOM 等于把 XSS 的判断交给每个调用点。
 *  这里统一做一件事：**先白名单清洗，再渲染**。
 *
 * 清洗器（lib/richTextSanitize）是纯 TS 实现，不依赖 DOM ——
 * 它只保留排版标签与安全链接，剥掉 on* 事件、style 与未知属性。
 * 渲染的是清洗后的字符串，所以这里用 dangerouslySetInnerHTML 是安全的：
 * 危险内容在到达这一步之前就已经没了。
 *
 * 与 RichTextEditor 的分工：
 *  · RichTextEditor —— 编辑侧，导出前也洗一遍；
 *  · RichTextView   —— 展示侧，渲染前再洗一遍。
 * 两头都洗，中间那段 HTML 才可信。
 */
export function RichTextView(props: {
  html?: string | null;
  className?: string;
}) {
  const safe = useMemo(
    () => sanitizeRichTextHtml(props.html ?? ''),
    [props.html],
  );
  if (!safe.trim()) return null;
  return (
    <div
      className={props.className ?? 'blog-rich'}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
