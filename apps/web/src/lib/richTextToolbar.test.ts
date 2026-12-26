/**
 * V2.6.5 · 富文本工具栏契约测试
 *
 * 用 headless Tiptap（element: null，不挂 DOM）跑一遍工具栏命令，断言：
 *  - H2 / H3 / H4 三档标题可用，且不含 H1（页面已有主标题）；
 *  - 加粗 / 列表 / 引用 / 链接 / 图片命令落到正确的 schema 节点与标记上；
 *  - 链接命令拒绝 javascript: 协议；
 *  - 撤销重做可用（Ctrl+Z / Ctrl+Shift+Z 的键位已注册）。
 *
 * 说明：本仓库的 vitest 跑在 node 环境，没有 jsdom，编辑器无法挂载，
 * 因此这里用「schema 的 parseDOM 标签」反查命令产出的 HTML 标签，
 * 与浏览器里 getHTML() 的结果一致。
 */
import { Editor } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { createRichTextExtensions, RICH_TEXT_HEADING_LEVELS } from './richTextExtensions';

type Doc = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Doc[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

/** 新建一个不依赖 DOM 的编辑器，并选中全部文字。 */
function makeEditor() {
  const editor = new Editor({
    extensions: createRichTextExtensions(),
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }],
    },
    element: null,
  });
  editor.commands.setTextSelection({ from: 1, to: 3 });
  return editor;
}

/** 取文档第一个块节点。 */
function firstBlock(doc: Doc): Doc {
  return (doc.content ?? [])[0];
}

/** 从 parseDOM 规则里取出纯标签名（去掉 a[href] / img[src]:not(...) 这类选择器）。 */
function baseTag(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  return tag.split('[')[0].split(':')[0];
}

/** 节点类型对应的 HTML 标签（取 schema 里第一个 parseDOM 规则）。 */
function tagOf(editor: Editor, nodeName: string): string | undefined {
  const rule = editor.schema.nodes[nodeName]?.spec.parseDOM?.[0] as { tag?: string } | undefined;
  return baseTag(rule?.tag);
}

/** 标记类型对应的 HTML 标签。 */
function markTagOf(editor: Editor, markName: string): string | undefined {
  const rule = editor.schema.marks[markName]?.spec.parseDOM?.[0] as { tag?: string } | undefined;
  return baseTag(rule?.tag);
}

describe('标题层级', () => {
  it('只提供 H2 / H3 / H4，不含 H1', () => {
    expect([...RICH_TEXT_HEADING_LEVELS]).toEqual([2, 3, 4]);
    expect(RICH_TEXT_HEADING_LEVELS).not.toContain(1);
  });

  it('schema 里注册了 h2 / h3 / h4 三个标签', () => {
    const editor = makeEditor();
    const tags = (editor.schema.nodes.heading.spec.parseDOM ?? []).map((r) => r.tag);
    expect(tags).toEqual(['h2', 'h3', 'h4']);
    expect(tags).not.toContain('h1');
  });

  it('标题节点的 HTML 标签就是 h2', () => {
    const editor = makeEditor();
    expect(tagOf(editor, 'heading')).toBe('h2');
  });

  it.each([2, 3, 4] as const)('切换到 H%s 会产出对应标题节点', (level) => {
    const editor = makeEditor();
    editor.commands.toggleHeading({ level });
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.type).toBe('heading');
    expect(block.attrs?.level).toBe(level);
    expect(tagOf(editor, 'heading')).toBe('h2');
  });

  it('再点一次同一档标题会退回正文', () => {
    const editor = makeEditor();
    editor.commands.toggleHeading({ level: 3 });
    editor.commands.toggleHeading({ level: 3 });
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.type).toBe('paragraph');
  });
});

describe('强调与列表', () => {
  it('加粗产出 strong 标记', () => {
    const editor = makeEditor();
    editor.commands.toggleBold();
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.content?.[0].marks?.map((m) => m.type)).toEqual(['bold']);
    expect(markTagOf(editor, 'bold')).toBe('strong');
  });

  it('斜体 / 下划线 / 删除线分别产出 em / u / s', () => {
    const editor = makeEditor();
    editor.commands.toggleItalic();
    editor.commands.toggleUnderline();
    editor.commands.toggleStrike();
    const marks = firstBlock(editor.state.doc.toJSON() as Doc).content?.[0].marks ?? [];
    expect(marks.map((m) => m.type).sort()).toEqual(['italic', 'strike', 'underline']);
    expect(markTagOf(editor, 'italic')).toBe('em');
    expect(markTagOf(editor, 'underline')).toBe('u');
    expect(markTagOf(editor, 'strike')).toBe('s');
  });

  it('无序列表产出 ul > li > p', () => {
    const editor = makeEditor();
    editor.commands.toggleBulletList();
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.type).toBe('bulletList');
    expect(block.content?.[0].type).toBe('listItem');
    expect(block.content?.[0].content?.[0].type).toBe('paragraph');
    expect(tagOf(editor, 'bulletList')).toBe('ul');
    expect(tagOf(editor, 'listItem')).toBe('li');
  });

  it('有序列表产出 ol > li > p', () => {
    const editor = makeEditor();
    editor.commands.toggleOrderedList();
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.type).toBe('orderedList');
    expect(block.content?.[0].type).toBe('listItem');
    expect(tagOf(editor, 'orderedList')).toBe('ol');
  });

  it('引用产出 blockquote', () => {
    const editor = makeEditor();
    editor.commands.toggleBlockquote();
    const block = firstBlock(editor.state.doc.toJSON() as Doc);
    expect(block.type).toBe('blockquote');
    expect(tagOf(editor, 'blockquote')).toBe('blockquote');
  });
});

describe('链接', () => {
  it('插入链接产出 link 标记与 href 属性', () => {
    const editor = makeEditor();
    editor.commands.setLink({ href: 'https://a.example' });
    const mark = firstBlock(editor.state.doc.toJSON() as Doc).content?.[0].marks?.[0];
    expect(mark?.type).toBe('link');
    expect(mark?.attrs?.href).toBe('https://a.example');
    expect(markTagOf(editor, 'link')).toBe('a');
  });

  it('javascript: 协议被拒绝，链接不会落到文档里', () => {
    const editor = makeEditor();
    const ok = editor.commands.setLink({ href: 'javascript:alert(1)' });
    expect(ok).toBe(false);
    const marks = firstBlock(editor.state.doc.toJSON() as Doc).content?.[0].marks ?? [];
    expect(marks).toHaveLength(0);
  });

  it('移除链接后 link 标记消失', () => {
    const editor = makeEditor();
    editor.commands.setLink({ href: 'https://a.example' });
    editor.commands.unsetLink();
    const marks = firstBlock(editor.state.doc.toJSON() as Doc).content?.[0].marks ?? [];
    expect(marks).toHaveLength(0);
  });
});

describe('图片', () => {
  it('插入图片产出 image 节点与 src 属性', () => {
    const editor = makeEditor();
    editor.commands.setImage({ src: '/gallery/a.webp', alt: '现场照片' });
    const doc = editor.state.doc.toJSON() as Doc;
    const node = doc.content?.find((n) => n.type === 'image');
    expect(node?.attrs?.src).toBe('/gallery/a.webp');
    expect(node?.attrs?.alt).toBe('现场照片');
    expect(tagOf(editor, 'image')).toBe('img');
  });
});

describe('撤销重做', () => {
  it('UndoRedo 扩展已启用', () => {
    const editor = makeEditor();
    expect(editor.extensionManager.extensions.some((e) => e.name === 'undoRedo')).toBe(true);
  });

  it('Ctrl+Z / Ctrl+Shift+Z 对应的键位已注册', () => {
    const editor = makeEditor();
    const ext = editor.extensionManager.extensions.find((e) => e.name === 'undoRedo');
    const addShortcuts = ext?.config.addKeyboardShortcuts as
      | ((this: unknown) => Record<string, unknown>)
      | undefined;
    const shortcuts = addShortcuts?.call({
      editor,
      name: 'undoRedo',
      options: ext?.options,
      storage: {},
      type: 'extension',
    });
    expect(Object.keys(shortcuts ?? {})).toContain('Mod-z');
    expect(Object.keys(shortcuts ?? {})).toContain('Shift-Mod-z');
  });

  it('undo / redo 命令存在', () => {
    const editor = makeEditor();
    expect(typeof editor.commands.undo).toBe('function');
    expect(typeof editor.commands.redo).toBe('function');
  });
});
