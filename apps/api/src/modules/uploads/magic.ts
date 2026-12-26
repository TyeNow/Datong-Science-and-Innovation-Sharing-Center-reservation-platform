import { Errors } from "../../common/errors/app-error";

/**
 * 上传文件类型校验：扩展名 + 魔数双校验。
 *
 * docx / xlsx 同为 Office Open XML（本质是 ZIP，PK 开头），单看文件头无法区分，
 * 因此在 ZIP 里找各自的特征条目名（word/document.xml、xl/workbook.xml）。
 * 这样既放行实验员提供的 Word 表格与学生回传的 Excel，又不会把任意 ZIP 改名骗过校验。
 */
const MAGIC: Array<{ type: string; test: (buf: Buffer) => boolean }> = [
  { type: "image/jpeg", test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", test: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  {
    type: "image/webp",
    test: (b) =>
      b.length > 12 &&
      b.toString("ascii", 0, 4) === "RIFF" &&
      b.toString("ascii", 8, 12) === "WEBP",
  },
  { type: "application/pdf", test: (b) => b.toString("ascii", 0, 5) === "%PDF-" },
  {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    test: (b) => isZip(b) && b.includes(Buffer.from("word/document.xml", "utf8")),
  },
  {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    test: (b) => isZip(b) && b.includes(Buffer.from("xl/workbook.xml", "utf8")),
  },
];

/** 扩展名 → 允许的 MIME 类型（docx/xlsx 需同时满足 ZIP 魔数与内部特征）。 */
const EXT_TYPES: Record<string, string[]> = {
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  webp: ["image/webp"],
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
};

function isZip(b: Buffer): boolean {
  return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07);
}

export function detectUpload(originalName: string, buf: Buffer): string {
  if (originalName.includes("..") || originalName.includes("/") || originalName.includes("\\")) {
    throw Errors.validation("文件名非法");
  }
  const parts = originalName.toLowerCase().split(".");
  if (parts.length > 2) throw Errors.validation("拒绝双扩展名");
  const ext = parts[parts.length - 1];
  const allowed = EXT_TYPES[ext];
  if (!allowed) throw Errors.validation("不支持的文件类型");
  const hit = MAGIC.find((m) => m.test(buf));
  if (!hit || !allowed.includes(hit.type)) throw Errors.validation("文件魔数与扩展名不一致");
  if (buf.includes(Buffer.from("<script", "utf8"))) throw Errors.validation("拒绝脚本内容");
  return hit.type;
}
