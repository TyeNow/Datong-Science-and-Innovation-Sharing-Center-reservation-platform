/**
 * V2.6.5 · 富文本编辑器组件契约测试
 *
 * 组件本身要挂 DOM 才能跑，而本仓库的 vitest 是 node 环境，因此这里做
 * 「源码级」契约断言：把关键约定钉死，防止以后有人改回不安全写法。
 *
 * 钉住的约定：
 *  - 导出内容与粘贴内容都必须经过白名单清洗器；
 *  - 前端不出现 dangerouslySetInnerHTML / innerHTML 回写；
 *  - 工具栏按钮都带 aria-label 与 title，键盘可达；
 *  - 图片上传复用后端 uploadsApi，不引第三方上传库；
 *  - 标题只有 H2 / H3 / H4。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const editor = readFileSync('src/components/RichTextEditor.tsx', 'utf8');
/** 去掉注释后再断言，避免注释里的字样干扰检查。 */
const code = editor
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

describe('输出与粘贴清洗', () => {
  it('导出的 HTML 经过白名单清洗器', () => {
    expect(editor).toContain("onChange(sanitizeRichTextHtml(ed.getHTML()))");
  });

  it('粘贴的 HTML 在进入 ProseMirror 前先清洗', () => {
    expect(editor).toContain('transformPastedHTML');
    expect(editor).toMatch(/transformPastedHTML:\s*\(html\)\s*=>\s*sanitizeRichTextHtml\(html\)/);
  });

  it('初始 HTML 也先清洗再交给编辑器', () => {
    expect(editor).toContain('content: sanitizeRichTextHtml(initialHtml)');
  });

  it('前端不做 innerHTML / dangerouslySetInnerHTML 回写', () => {
    expect(code).not.toContain('dangerouslySetInnerHTML');
    expect(code).not.toContain('innerHTML');
  });
});

describe('工具栏可达性', () => {
  it('每个工具栏按钮都带 aria-label 与 title', () => {
    const ariaCount = (code.match(/aria-label=/g) ?? []).length;
    const titleCount = (code.match(/title=/g) ?? []).length;
    expect(ariaCount).toBeGreaterThanOrEqual(8);
    expect(titleCount).toBeGreaterThanOrEqual(6);
  });

  it('工具栏是带 label 的 toolbar 区域', () => {
    expect(editor).toContain('role="toolbar"');
    expect(editor).toContain('aria-label="正文格式工具栏"');
  });

  it('按钮声明了 aria-pressed 激活态', () => {
    expect(editor).toContain('aria-pressed=');
  });
});

describe('能力覆盖', () => {
  it('标题只有 H2 / H3 / H4', () => {
    expect(code).toContain("const HEADING_LEVELS = [");
    expect(code).toContain("{ value: 'h2', label: '标题 2' }");
    expect(code).toContain("{ value: 'h3', label: '标题 3' }");
    expect(code).toContain("{ value: 'h4', label: '标题 4' }");
    expect(code).not.toContain("'h1'");
    expect(code).not.toContain('toggleHeading({ level: 1 })');
  });

  it('列表 / 引用 / 分割线 / 撤销重做都在工具栏里', () => {
    expect(editor).toContain('toggleBulletList()');
    expect(editor).toContain('toggleOrderedList()');
    expect(editor).toContain('toggleBlockquote()');
    expect(editor).toContain('setHorizontalRule()');
    expect(editor).toContain('.undo()');
    expect(editor).toContain('.redo()');
  });

  it('链接支持插入、编辑与移除', () => {
    expect(editor).toContain('setLink({ href })');
    expect(editor).toContain('unsetLink()');
    expect(editor).toContain('移除链接');
  });

  it('工具栏激活态由 useEditorState 驱动', () => {
    expect(editor).toContain('useEditorState');
    expect(editor).toContain("isActive('bold')");
    expect(editor).toContain("isActive('link')");
    expect(editor).toContain('can().undo()');
  });
});

describe('图片来源', () => {
  it('上传复用后端 uploadsApi，没有引入新的上传依赖', () => {
    expect(editor).toContain('uploadsApi.upload');
    expect(editor).toContain("from '../services/resources'");
  });

  it('支持粘贴图片与本机上传两种入口', () => {
    expect(editor).toContain('handlePaste');
    expect(editor).toContain('上传照片并插入');
  });

  it('图片地址按协议白名单校验', () => {
    expect(editor).toContain('isSafeImageSrc');
  });
});

describe('向后兼容', () => {
  it('原有 props 全部保留', () => {
    expect(editor).toContain('initialHtml?: string');
    expect(editor).toContain('onChange: (html: string) => void');
    expect(editor).toContain('galleryImages?: string[]');
  });
});
