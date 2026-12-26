import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import type { Extensions } from '@tiptap/react';

/** 标题层级：页面已有主标题，正文只给到 H2 / H3 / H4。 */
export const RICH_TEXT_HEADING_LEVELS = [2, 3, 4] as const;

/** 正文区的占位提示。 */
export const RICH_TEXT_PLACEHOLDER =
  '从这里开始写正文…可选中文字套用标题、加粗、列表、引用，或插入现场照片';

/**
 * 编辑器扩展集合（组件与单测共用一份，避免测试与线上行为漂移）。
 *
 * StarterKit v3 自带 Link / Underline / Strike / 引用 / 列表 / 标题 / UndoRedo，
 * 因此不需要引入任何新的第三方依赖。
 */
export function createRichTextExtensions(): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [...RICH_TEXT_HEADING_LEVELS] },
      link: { openOnClick: false, autolink: true },
    }),
    Image.configure({ inline: false, allowBase64: false }),
    Placeholder.configure({ placeholder: RICH_TEXT_PLACEHOLDER }),
  ];
}
