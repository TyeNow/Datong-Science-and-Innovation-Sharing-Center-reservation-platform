/**
 * CSV / Excel 单元格安全工具（全站唯一口径）。
 *
 * 背景：本平台有三处 CSV 导出（预约台账、量表数据、教学资料质控台账），
 * 早期各自写了 `"${String(v).replace(/"/g,'""')}"`，只防了引号截断，
 * 没防「公式注入」——用户把事由填成 `=HYPERLINK(...)` 或 `@SUM(...)`，
 * 管理员用 Excel 打开导出文件就会执行公式。这里统一收敛到一个函数。
 */

/** 控制字符会破坏 CSV 行结构，也可能被表格软件当作指令前缀。 */
function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * 公式注入防护：以 `= + - @` 开头、或含控制字符的值，前置单引号强制按文本解析。
 * 保持纯文本语义，不改写用户原始内容（前缀引号在 Excel 中不显示）。
 */
export function sanitizeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text) || hasControlChar(text)) return `'${text}`;
  return text;
}

/** RFC 4180 引号包裹 + 公式注入防护，供所有 CSV 导出复用。 */
export function csvCell(value: unknown): string {
  return `"${sanitizeCell(value).replace(/"/g, '""')}"`;
}

/** 生成带 UTF-8 BOM 的 CSV 文本，保证中文在 Excel 中不乱码。 */
export function csvDocument(header: unknown[], rows: unknown[][]): string {
  const lines = [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return `\uFEFF${lines.join("\r\n")}`;
}
