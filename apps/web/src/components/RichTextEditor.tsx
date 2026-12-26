import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Button, Input, Modal, Select, Tooltip, message } from 'antd';
import { useEffect, useRef, useState } from 'react';

type Props = {
  /** 初始 HTML（已清洗）；组件按 key 重建，故无需受控回灌 */
  initialHtml?: string;
  onChange: (html: string) => void;
  /** 可选的活动图库图片，供插图时直接挑选 */
  galleryImages?: string[];
};

const HEADINGS = [
  { value: 'p', label: '正文' },
  { value: 'h2', label: '标题 2' },
  { value: 'h3', label: '标题 3' },
];

/** Halo 式所见即所得编辑器：标题、强调、列表、引用、链接、图片、分割线、撤销重做。 */
export function RichTextEditor({ initialHtml = '', onChange, galleryImages = [] }: Props) {
  const [imgOpen, setImgOpen] = useState(false);
  const [imgSrc, setImgSrc] = useState('');
  const [imgAlt, setImgAlt] = useState('');
  const [, forceTick] = useState(0);
  const lastEmitted = useRef(initialHtml);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false, autolink: true },
      }),
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: '从这里开始写正文…可选中文字套用标题、加粗、列表、引用，或插入现场照片' }),
    ],
    content: initialHtml || '<p></p>',
    editorProps: {
      attributes: { class: 'rte-prose' },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      lastEmitted.current = html;
      onChange(html);
      forceTick((v) => v + 1);
    },
    onSelectionUpdate: () => forceTick((v) => v + 1),
  });

  // 外部切换文章（key 重建）时保持输出同步
  useEffect(() => {
    lastEmitted.current = initialHtml;
  }, [initialHtml]);

  function run(fn: (chain: ReturnType<NonNullable<typeof editor>['chain']>) => void) {
    if (!editor) return;
    fn(editor.chain().focus());
  }

  function currentHeading() {
    if (!editor) return 'p';
    if (editor.isActive('heading', { level: 2 })) return 'h2';
    if (editor.isActive('heading', { level: 3 })) return 'h3';
    return 'p';
  }

  function setLink() {
    if (!editor) return;
    const prev = (editor.getAttributes('link').href as string | undefined) || '';
    const url = window.prompt('链接地址（https:// 或 / 开头，留空移除链接）', prev || 'https://');
    if (url === null) return;
    const href = url.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    if (!/^(https?:\/\/|\/)/i.test(href)) {
      message.warning('只支持 http(s) 或站内 / 开头的地址');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
  }

  function insertImage() {
    const src = imgSrc.trim();
    if (!/^(https?:\/\/|\/)/i.test(src)) {
      message.warning('请选择图库图片，或填写 http(s) / 站内 / 开头的地址');
      return;
    }
    editor?.chain().focus().setImage({ src, alt: imgAlt.trim() }).run();
    setImgOpen(false);
    setImgSrc('');
    setImgAlt('');
  }

  const btn = (label: string, title: string, active: boolean, onClick: () => void, disabled = false) => (
    <Tooltip title={title} key={title}>
      <Button
        size="small"
        type="text"
        disabled={disabled}
        className={`rte-btn${active ? ' is-active' : ''}`}
        onClick={onClick}
      >
        {label}
      </Button>
    </Tooltip>
  );

  return (
    <div className="rte">
      <div className="rte-toolbar">
        <Select
          size="small"
          value={currentHeading()}
          onChange={(v) => {
            if (!editor) return;
            if (v === 'p') editor.chain().focus().setParagraph().run();
            else editor.chain().focus().toggleHeading({ level: Number(v.slice(1)) as 2 | 3 }).run();
          }}
          options={HEADINGS}
          style={{ width: 96 }}
        />
        <span className="rte-sep" />
        {btn('B', '加粗', Boolean(editor?.isActive('bold')), () => run((c) => c.toggleBold().run()))}
        {btn('I', '斜体', Boolean(editor?.isActive('italic')), () => run((c) => c.toggleItalic().run()))}
        {btn('U', '下划线', Boolean(editor?.isActive('underline')), () => run((c) => c.toggleUnderline().run()))}
        {btn('S', '删除线', Boolean(editor?.isActive('strike')), () => run((c) => c.toggleStrike().run()))}
        <span className="rte-sep" />
        {btn('• 列表', '无序列表', Boolean(editor?.isActive('bulletList')), () => run((c) => c.toggleBulletList().run()))}
        {btn('1. 列表', '有序列表', Boolean(editor?.isActive('orderedList')), () => run((c) => c.toggleOrderedList().run()))}
        {btn('❝ 引用', '引用', Boolean(editor?.isActive('blockquote')), () => run((c) => c.toggleBlockquote().run()))}
        {btn('— 分隔', '分割线', false, () => run((c) => c.setHorizontalRule().run()))}
        <span className="rte-sep" />
        {btn('链接', '插入 / 移除链接', Boolean(editor?.isActive('link')), setLink)}
        {btn('图片', '插入照片', false, () => setImgOpen(true))}
        <span className="rte-sep" />
        {btn('↶', '撤销', false, () => run((c) => c.undo().run()), !editor?.can().undo())}
        {btn('↷', '重做', false, () => run((c) => c.redo().run()), !editor?.can().redo())}
        <span className="rte-count">{editor?.storage.characterCount?.characters?.() ?? editor?.getText().length ?? 0} 字</span>
      </div>

      <EditorContent editor={editor} className="rte-content" />

      <Modal
        title="插入现场照片"
        open={imgOpen}
        okText="插入"
        cancelText="取消"
        onCancel={() => setImgOpen(false)}
        onOk={insertImage}
        width={560}
      >
        <p className="meta">从已发布的活动图库挑选，或直接填写图片地址（http(s):// 或 / 开头）。</p>
        {galleryImages.length > 0 ? (
          <Select
            showSearch
            allowClear
            placeholder="选择图库图片"
            style={{ width: '100%', marginBottom: 10 }}
            value={imgSrc || undefined}
            onChange={(v) => setImgSrc(v || '')}
            options={galleryImages.map((src) => ({ value: src, label: src }))}
          />
        ) : null}
        <Input
          value={imgSrc}
          onChange={(e) => setImgSrc(e.target.value)}
          placeholder="/gallery/art-tech-festival/02.webp"
          style={{ marginBottom: 10 }}
        />
        <Input
          value={imgAlt}
          onChange={(e) => setImgAlt(e.target.value)}
          placeholder="图片说明（可选，例如：机器人展台 · 现场调试）"
        />
      </Modal>
    </div>
  );
}
