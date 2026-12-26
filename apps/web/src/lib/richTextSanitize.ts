/**
 * 前端富文本白名单清洗器
 *
 * 为什么自己写：apps/web 没有装 dompurify / sanitize-html，而本仓库的 vitest
 * 跑在 node 环境（没有 DOMParser，也没有 jsdom），所以清洗逻辑必须与 DOM 解耦，
 * 才能被单测覆盖。实现方式是「自带的 HTML 分词器 + 白名单重建」：
 * 全程不碰 innerHTML，也就不会把原始粘贴内容回写进页面。
 *
 * 白名单口径与后端 apps/api/src/modules/showcases/showcases.service.ts 的
 * cleanHtml 保持一致（标签、属性、URL 协议、p.rich-caption 都一致），
 * 前端先洗一道、后端再洗一道，保存后不会被后端改写。
 */

/** 保留的标签：与后端 allowedTags 对齐。 */
const KEEP_TAGS = new Set([
  'p', 'br', 'h2', 'h3', 'h4', 'blockquote', 'strong', 'em', 'u', 's',
  'ul', 'ol', 'li', 'a', 'img', 'hr', 'code', 'pre',
]);

/** 标签别名：外部网页常见写法归一到白名单标签（b/i/strike/del/ins）。 */
const TAG_ALIAS: Record<string, string> = {
  b: 'strong',
  i: 'em',
  strike: 's',
  del: 's',
  ins: 'u',
};

/** 连内容一起丢弃的标签：与后端 nonTextTags 对齐。 */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object',
]);

/** 空元素：不需要闭合标签。 */
const VOID_TAGS = new Set(['br', 'hr', 'img', 'wbr']);

/** 各标签允许保留的属性：与后端 allowedAttributes 对齐。 */
const ALLOWED_ATTRS: Record<string, string[]> = {
  a: ['href', 'target', 'rel'],
  img: ['src', 'alt', 'title'],
  p: ['class'],
};

/** p 允许的 class：与后端 allowedClasses 对齐。 */
const ALLOWED_CLASSES: Record<string, string[]> = {
  p: ['rich-caption'],
};

/** 链接允许的协议：http(s) / mailto / 站内相对路径（不允许 // 外链）。 */
const SAFE_HREF = /^(https?:\/\/|mailto:|\/(?!\/))/i;
/** 图片允许的协议：http(s) / 站内相对路径。 */
const SAFE_IMG_SRC = /^(https?:\/\/|\/(?!\/))/i;

export type SafeUrlKind = 'href' | 'img';

/** 判断一个链接地址是否安全（可写进 a[href]）。 */
export function isSafeHref(value: string): boolean {
  return SAFE_HREF.test(value.trim());
}

/** 判断一个图片地址是否安全（可写进 img[src]）。 */
export function isSafeImageSrc(value: string): boolean {
  return SAFE_IMG_SRC.test(value.trim());
}

/** 判断 URL 是否安全（按用途区分协议集合）。 */
export function isSafeUrl(value: string, kind: SafeUrlKind = 'href'): boolean {
  return kind === 'img' ? isSafeImageSrc(value) : isSafeHref(value);
}

type Attr = { name: string; value: string };

/** 解析标签属性串，返回 name/value 列表。 */
function parseAttrs(inner: string): Attr[] {
  const attrs: Attr[] = [];
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner)) !== null) {
    attrs.push({
      name: m[1].toLowerCase(),
      value: m[2] ?? m[3] ?? m[4] ?? '',
    });
  }
  return attrs;
}

/** 找到标签的结束位置（跳过引号里的 '>'）。找不到返回 -1。 */
function findTagEnd(src: string, start: number): number {
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

/** 文本片段：转义裸露的 '<' 与 '&'，已有实体（&amp; &lt; &#39; …）保持原样。 */
function escapeText(text: string): string {
  return text
    .replace(/&(?![a-zA-Z][a-zA-Z0-9]*;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;')
    .replace(/</g, '&lt;');
}

/** 属性值转义：与文本同样保留已有实体，避免 &amp; 被二次转义。 */
function escapeAttr(value: string): string {
  return value
    .replace(/&(?![a-zA-Z][a-zA-Z0-9]*;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;');
}

/** 跳过纯文本元素（script/style/textarea…）的内容。 */
function skipRawText(src: string, from: number, tag: string): number {
  const re = new RegExp(`</${tag}\\s*>`, 'i');
  const m = re.exec(src.slice(from));
  return m ? from + m.index + m[0].length : src.length;
}

/**
 * 清洗一段 HTML：只保留白名单标签与属性，危险协议与事件属性一律剔除。
 * 输出标签始终闭合，属性始终用双引号包裹。
 */
export function sanitizeRichTextHtml(input: string | null | undefined): string {
  if (!input) return '';
  const src = input;
  const stack: string[] = [];
  let out = '';
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      out += escapeText(src.slice(i));
      break;
    }
    if (lt > i) out += escapeText(src.slice(i, lt));

    // 注释 / 声明：直接丢弃
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith('<!', lt) || src.startsWith('<?', lt)) {
      const end = src.indexOf('>', lt);
      i = end < 0 ? src.length : end + 1;
      continue;
    }

    const nameMatch = /^<\/?([a-zA-Z][a-zA-Z0-9:-]*)/.exec(src.slice(lt, lt + 64));
    if (!nameMatch) {
      out += '&lt;';
      i = lt + 1;
      continue;
    }
    const isClose = src[lt + 1] === '/';
    const rawName = nameMatch[1].toLowerCase();
    const tagEnd = findTagEnd(src, lt);
    if (tagEnd < 0) {
      out += escapeText(src.slice(lt));
      break;
    }
    const inner = src.slice(lt + nameMatch[0].length, tagEnd);
    const selfClosing = /\/\s*$/.test(inner);

    // 连内容一起丢弃的元素
    if (DROP_WITH_CONTENT.has(rawName)) {
      if (!isClose) {
        i = skipRawText(src, tagEnd + 1, rawName);
        continue;
      }
      i = tagEnd + 1;
      continue;
    }

    const tag = TAG_ALIAS[rawName] ?? rawName;

    if (isClose) {
      const idx = stack.lastIndexOf(tag);
      if (idx >= 0) {
        while (stack.length > idx) out += `</${stack.pop()}>`;
      }
      i = tagEnd + 1;
      continue;
    }

    if (!KEEP_TAGS.has(tag)) {
      // 不在白名单的标签：丢弃标签本身，保留内部文字（降级为纯文本）
      i = tagEnd + 1;
      continue;
    }

    const attrs = parseAttrs(inner);
    const parts: string[] = [];
    for (const attr of attrs) {
      if (attr.name.startsWith('on')) continue;
      if (attr.name === 'style') continue;
      const allow = ALLOWED_ATTRS[tag];
      if (!allow || !allow.includes(attr.name)) continue;
      if (attr.name === 'href') {
        if (!isSafeHref(attr.value)) continue;
        parts.push(` href="${escapeAttr(attr.value.trim())}"`);
        // 与后端 transformTags 一致：外链一律带 noopener noreferrer + _blank
        parts.push(' rel="noopener noreferrer"');
        parts.push(' target="_blank"');
        continue;
      }
      if (attr.name === 'target' || attr.name === 'rel') {
        // 统一由 href 分支写入，避免属性重复
        continue;
      }
      if (attr.name === 'src') {
        if (!isSafeImageSrc(attr.value)) continue;
        parts.push(` src="${escapeAttr(attr.value.trim())}"`);
        continue;
      }
      if (attr.name === 'class') {
        const allowClasses = ALLOWED_CLASSES[tag] ?? [];
        const kept = attr.value.split(/\s+/).filter((c) => c && allowClasses.includes(c));
        if (!kept.length) continue;
        parts.push(` class="${escapeAttr(kept.join(' '))}"`);
        continue;
      }
      parts.push(` ${attr.name}="${escapeAttr(attr.value)}"`);
    }

    // 没有合法 src 的图片直接丢掉
    if (tag === 'img' && !parts.some((p) => p.startsWith(' src='))) {
      i = tagEnd + 1;
      continue;
    }

    out += `<${tag}${parts.join('')}>`;
    if (!VOID_TAGS.has(tag) && !selfClosing) stack.push(tag);
    i = tagEnd + 1;
  }

  while (stack.length) out += `</${stack.pop()}>`;
  return out.trim();
}

/** 清洗并裁剪长度（后端最多存 60000 字符）。 */
export function sanitizeRichTextHtmlForStore(input: string, max = 60000): string {
  return sanitizeRichTextHtml(input).slice(0, max);
}
