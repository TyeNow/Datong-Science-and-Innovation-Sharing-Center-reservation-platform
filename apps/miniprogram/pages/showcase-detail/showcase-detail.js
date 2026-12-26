const { showcases } = require('../../utils/api');
const { galleryFor, HOST } = require('../../utils/gallery');
const { formatDate } = require('../../utils/format');

function abs(url) {
  if (!url) return '';
  return /^https?:\/\//.test(url) ? url : `${HOST}${url}`;
}

/** rich-text 不继承页面 WXSS，样式只能内联；单位用 px（rpx 在内联样式里不生效） */
const INLINE = {
  p: 'margin:0 0 14px;font-size:15px;line-height:1.9;color:#1b2733;',
  h2: 'margin:24px 0 10px;font-size:19px;font-weight:650;color:#0d3d5c;',
  h3: 'margin:20px 0 8px;font-size:17px;font-weight:650;color:#0d3d5c;',
  blockquote: 'margin:18px 0;padding:10px 14px;background:#f2f7fa;color:#3a5367;border-left:3px solid #9dc3d9;',
  ul: 'padding-left:22px;margin:0 0 14px;',
  ol: 'padding-left:22px;margin:0 0 14px;',
  li: 'margin:4px 0;font-size:15px;line-height:1.8;',
  a: 'color:#01507c;',
  strong: 'color:#0d3d5c;',
  hr: 'border:none;border-top:1px solid #e3e9ef;margin:22px 0;',
  pre: 'padding:12px;background:#0f2739;color:#dcecf6;border-radius:6px;',
};
const CAPTION = 'margin:-4px 0 18px;text-align:center;color:#7a8896;font-size:12px;line-height:1.6;';

function absHtml(html) {
  let out = String(html || '')
    .replace(/src="\/(?!\/)([^"]*)"/g, (_, p) => `src="${HOST}/${p}"`)
    .replace(/href="\/(?!\/)([^"]*)"/g, (_, p) => `href="${HOST}/${p}"`);
  out = out.replace(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi, (m, close, tag, attrs) => {
    const key = tag.toLowerCase();
    if (close) return m;
    if (key === 'img') {
      // rich-text 的 img 靠 width 属性撑满，样式内联只是兜底
      if (/style=/.test(attrs)) return m;
      return `<img style="display:block;width:100%;border-radius:8px;margin:14px 0;" width="100%"${attrs}>`;
    }
    if (!INLINE[key] || /style=/.test(attrs)) return m;
    const style = key === 'p' && /rich-caption/.test(attrs) ? CAPTION : INLINE[key];
    return `<${tag} style="${style}"${attrs}>`;
  });
  return out;
}

Page({
  data: {
    loading: true,
    error: '',
    item: null,
    cover: '',
    dateText: '',
    useRich: false,
    richHtml: '',
    paragraphs: [],
    blocks: [],
  },

  onLoad(query) {
    const id = query.id || '';
    if (!id) {
      this.setData({ loading: false, error: '缺少文章编号' });
      return;
    }
    showcases
      .get(id)
      .then((item) => {
        const g = galleryFor(item.title);
        const cover = abs(item.cover_storage_key || (g && g.images[0]) || '');
        const paragraphs = String(item.content || '')
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean);
        let blocks = (item.blocks || []).map((b) => ({ ...b, src: abs(b.src) }));
        if (!blocks.length && g) {
          blocks = [
            { type: 'paragraph', text: g.summary },
            ...g.images.map((src, i) => ({
              type: 'image',
              src,
              caption: `${item.title} · 现场照片 ${i + 1}`,
            })),
          ];
        }
        this.setData({
          loading: false,
          item,
          cover,
          dateText: formatDate(item.published_at || ''),
          useRich: Boolean(item.body_html && item.body_html.trim()),
          richHtml: absHtml(item.body_html),
          paragraphs,
          blocks,
        });
        wx.setNavigationBarTitle({ title: item.title });
      })
      .catch(() => this.setData({ loading: false, error: '文章不存在或已下架' }));
  },
});
