import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Button, Input, Modal, Select, Tooltip, message } from 'antd';
import { useRef, useState } from 'react';
import { uploadsApi } from '../services/resources';
import { createRichTextExtensions } from '../lib/richTextExtensions';
import { isSafeHref, isSafeImageSrc, sanitizeRichTextHtml } from '../lib/richTextSanitize';

type Props = {
  /** 初始 HTML（已清洗）；组件按 key 重建，故无需受控回灌 */
  initialHtml?: string;
  onChange: (html: string) => void;
  /** 可选的活动图库图片，供插图时直接挑选 */
  galleryImages?: string[];
  /** 是否允许本机上传照片（后端上传接口限教师/管理员）；默认允许 */
  allowUpload?: boolean;
};

const HEADING_LEVELS = [
  { value: 'h2', label: '标题 2' },
  { value: 'h3', label: '标题 3' },
  { value: 'h4', label: '标题 4' },
] as const;

/**
 * 类 Halo 的所见即所得编辑器。
 *
 * 能力：H2/H3/H4 标题切换、有序/无序列表、引用、加粗/斜体/下划线/删除线、
 * 链接增改删、图片（图库 / 链接 / 上传 / 粘贴）、分割线、撤销重做，
 * 以及工具栏激活态反馈（光标落在加粗里时按钮立刻变实）。
 *
 * 安全：粘贴的 HTML 走白名单清洗（剥离 script/style/事件属性/危险协议），
 * 导出的 HTML 同样再洗一遍，前端不产生 dangerouslySetInnerHTML。
 */
export function RichTextEditor({
  initialHtml = '',
  onChange,
  galleryImages = [],
  allowUpload = true,
}: Props) {
  const [imgOpen, setImgOpen] = useState(false);
  const [imgSrc, setImgSrc] = useState('');
  const [imgAlt, setImgAlt] = useState('');
  const [uploading, setUploading] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [linkExists, setLinkExists] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: createRichTextExtensions(),
    content: sanitizeRichTextHtml(initialHtml) || '<p></p>',
    editorProps: {
      attributes: { class: 'rte-prose' },
      // 粘贴清洗：先按白名单过滤，再交给 ProseMirror 解析
      transformPastedHTML: (html) => sanitizeRichTextHtml(html),
      // 粘贴图片：走与工具栏上传相同的后端接口。
      // 只在剪贴板里没有 HTML 片段时接管，否则「从网页复制一段图文」会被吞掉。
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData;
        if (!clipboard || clipboard.types.includes('text/html')) return false;
        const files = Array.from(clipboard.files ?? []);
        const picture = files.find((f) => f.type.startsWith('image/'));
        if (!picture) return false;
        event.preventDefault();
        void uploadPicture(picture);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange(sanitizeRichTextHtml(ed.getHTML()));
    },
  });

  /** 工具栏状态：随事务与光标变化刷新，保证激活态准确。 */
  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: Boolean(ed?.isActive('bold')),
      italic: Boolean(ed?.isActive('italic')),
      underline: Boolean(ed?.isActive('underline')),
      strike: Boolean(ed?.isActive('strike')),
      bulletList: Boolean(ed?.isActive('bulletList')),
      orderedList: Boolean(ed?.isActive('orderedList')),
      blockquote: Boolean(ed?.isActive('blockquote')),
      link: Boolean(ed?.isActive('link')),
      heading: ed?.isActive('heading', { level: 2 })
        ? 'h2'
        : ed?.isActive('heading', { level: 3 })
          ? 'h3'
          : ed?.isActive('heading', { level: 4 })
            ? 'h4'
            : 'p',
      canUndo: Boolean(ed?.can().undo()),
      canRedo: Boolean(ed?.can().redo()),
      chars: ed?.getText().length ?? 0,
    }),
  });

  async function uploadPicture(file: File) {
    setUploading(true);
    try {
      const res = await uploadsApi.upload(file);
      editor?.chain().focus().setImage({ src: res.url, alt: file.name }).run();
      message.success('照片已插入');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '上传失败，请改用图库或图片链接插入');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function openLinkDialog() {
    if (!editor) return;
    const current = (editor.getAttributes('link').href as string | undefined) ?? '';
    setLinkValue(current);
    setLinkExists(Boolean(current) || editor.isActive('link'));
    setLinkOpen(true);
  }

  function applyLink() {
    if (!editor) return;
    const href = linkValue.trim();
    if (!href) {
      message.warning('请填写链接地址，或点「移除链接」');
      return;
    }
    if (!isSafeHref(href)) {
      message.warning('只支持 http(s) / mailto: / 站内 / 开头的地址');
      return;
    }
    const { from, to } = editor.state.selection;
    if (from === to) {
      // 没有选中文字时，用地址本身作为链接文字
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: href,
          marks: [{ type: 'link', attrs: { href } }],
        })
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkOpen(false);
  }

  function removeLink() {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    setLinkOpen(false);
  }

  function insertImage() {
    const src = imgSrc.trim();
    if (!isSafeImageSrc(src)) {
      message.warning('请选择图库图片，或填写 http(s) / 站内 / 开头的地址');
      return;
    }
    editor?.chain().focus().setImage({ src, alt: imgAlt.trim() }).run();
    setImgOpen(false);
    setImgSrc('');
    setImgAlt('');
  }

  const btn = (
    label: string,
    title: string,
    active: boolean,
    onClick: () => void,
    disabled = false,
  ) => (
    <Tooltip title={title} key={title}>
      <Button
        size="small"
        type="text"
        disabled={disabled}
        className={`rte-btn${active ? ' is-active' : ''}`}
        aria-label={title}
        aria-pressed={active}
        title={title}
        onClick={onClick}
      >
        {label}
      </Button>
    </Tooltip>
  );

  const heading = state?.heading ?? 'p';

  return (
    <div className="rte">
      <div className="rte-toolbar" role="toolbar" aria-label="正文格式工具栏">
        <Button
          size="small"
          type="text"
          className={`rte-btn${heading === 'p' ? ' is-active' : ''}`}
          aria-label="正文段落"
          aria-pressed={heading === 'p'}
          title="正文段落"
          onClick={() => editor?.chain().focus().setParagraph().run()}
        >
          正文
        </Button>
        {HEADING_LEVELS.map((h) => (
          <Button
            key={h.value}
            size="small"
            type="text"
            className={`rte-btn${heading === h.value ? ' is-active' : ''}`}
            aria-label={h.label}
            aria-pressed={heading === h.value}
            title={h.label}
            onClick={() =>
              editor?.chain().focus().toggleHeading({ level: Number(h.value.slice(1)) as 2 | 3 | 4 }).run()
            }
          >
            {h.value.toUpperCase()}
          </Button>
        ))}
        <span className="rte-sep" />
        {btn('B', '加粗', Boolean(state?.bold), () => editor?.chain().focus().toggleBold().run())}
        {btn('I', '斜体', Boolean(state?.italic), () => editor?.chain().focus().toggleItalic().run())}
        {btn('U', '下划线', Boolean(state?.underline), () => editor?.chain().focus().toggleUnderline().run())}
        {btn('S', '删除线', Boolean(state?.strike), () => editor?.chain().focus().toggleStrike().run())}
        <span className="rte-sep" />
        {btn('• 列表', '无序列表', Boolean(state?.bulletList), () => editor?.chain().focus().toggleBulletList().run())}
        {btn('1. 列表', '有序列表', Boolean(state?.orderedList), () => editor?.chain().focus().toggleOrderedList().run())}
        {btn('❝ 引用', '引用', Boolean(state?.blockquote), () => editor?.chain().focus().toggleBlockquote().run())}
        {btn('— 分隔', '分割线', false, () => editor?.chain().focus().setHorizontalRule().run())}
        <span className="rte-sep" />
        {btn('链接', '插入 / 编辑 / 移除链接', Boolean(state?.link), openLinkDialog)}
        {btn('图片', '插入照片', false, () => setImgOpen(true))}
        <span className="rte-sep" />
        {btn('↶', '撤销', false, () => editor?.chain().focus().undo().run(), !state?.canUndo)}
        {btn('↷', '重做', false, () => editor?.chain().focus().redo().run(), !state?.canRedo)}
        <span className="rte-count">{state?.chars ?? 0} 字</span>
      </div>

      <EditorContent editor={editor} className="rte-content" />

      <Modal
        title="插入链接"
        open={linkOpen}
        okText="应用链接"
        cancelText="取消"
        onCancel={() => setLinkOpen(false)}
        onOk={applyLink}
        width={520}
      >
        <p className="meta">支持 http(s) / mailto: / 站内 / 开头的地址；选中文字后再插入即为超链接。</p>
        <Input
          value={linkValue}
          onChange={(e) => setLinkValue(e.target.value)}
          placeholder="https://example.com 或 /showcases/xxx"
          aria-label="链接地址"
          onPressEnter={applyLink}
        />
        {linkExists ? (
          <Button size="small" danger style={{ marginTop: 10 }} onClick={removeLink}>
            移除链接
          </Button>
        ) : null}
      </Modal>

      <Modal
        title="插入现场照片"
        open={imgOpen}
        okText="插入"
        cancelText="取消"
        onCancel={() => setImgOpen(false)}
        onOk={insertImage}
        width={560}
      >
        <p className="meta">
          支持站内 / 路径或 http(s) 地址，也可以直接上传现场照片（jpg / png / webp）。
        </p>
        {galleryImages.length > 0 ? (
          <Select
            showSearch
            allowClear
            placeholder="选择图库图片"
            style={{ width: '100%', marginBottom: 10 }}
            value={imgSrc || undefined}
            aria-label="图库图片"
            onChange={(v) => setImgSrc(v || '')}
            options={galleryImages.map((src) => ({ value: src, label: src }))}
          />
        ) : null}
        <Input
          value={imgSrc}
          onChange={(e) => setImgSrc(e.target.value)}
          placeholder="/gallery/art-tech-festival/02.webp"
          aria-label="图片地址"
          style={{ marginBottom: 10 }}
        />
        <Input
          value={imgAlt}
          onChange={(e) => setImgAlt(e.target.value)}
          placeholder="图片说明（可选，例如：机器人展台 · 现场调试）"
          aria-label="图片说明"
        />
        {allowUpload ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadPicture(f);
              }}
            />
            <Button
              size="small"
              loading={uploading}
              style={{ marginTop: 12 }}
              onClick={() => fileRef.current?.click()}
            >
              上传照片并插入
            </Button>
            <p className="meta" style={{ marginTop: 8 }}>
              也可以直接把图片粘贴进正文区，效果相同。
            </p>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
