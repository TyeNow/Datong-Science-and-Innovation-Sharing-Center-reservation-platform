const WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
const CHECK_CODES = "10X98765432";

function validBirthDate(id: string): boolean {
  const year = Number(id.slice(6, 10));
  const month = Number(id.slice(10, 12));
  const day = Number(id.slice(12, 14));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function checksumOk(id: string): boolean {
  const sum = WEIGHTS.reduce((total, weight, index) => total + Number(id[index]) * weight, 0);
  return CHECK_CODES[sum % 11] === id[17];
}

/** 教师自助注册账号：18 位身份证号码。G 前缀已废除，新注册不再生成带 G 的账号。 */
export function normalizeIdPrincipal(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  if (!/^\d{17}[\dX]$/.test(value)) return null;
  return validBirthDate(value) && checksumOk(value) ? value : null;
}

/**
 * 身份证号的失败原因细分。
 * 此前所有失败都归成 null，接口只能回一句「不是 18 位身份证号码」——
 * 但长度对、只是校验位错的人拿到的提示是误导性的。
 * 返回中文原因，给接口直接用。
 */
export type IdPrincipalIssue = "format" | "birthdate" | "checksum";

export function describeIdPrincipalIssue(raw: string): IdPrincipalIssue | null {
  const value = raw.trim().toUpperCase();
  if (!/^\d{17}[\dX]$/.test(value)) return "format";
  if (!validBirthDate(value)) return "birthdate";
  if (!checksumOk(value)) return "checksum";
  return null;
}

const ISSUE_TEXT: Record<IdPrincipalIssue, string> = {
  format: "账号应为 18 位身份证号码",
  birthdate: "身份证号里的出生日期不合法，请核对",
  checksum: "身份证号校验位不对，请核对末位",
};

/** 失败原因 → 给用户看的话。 */
export function idPrincipalIssueText(raw: string): string {
  const issue = describeIdPrincipalIssue(raw);
  return issue ? ISSUE_TEXT[issue] : "";
}

/** 仅用于兼容历史 G 账号的登录与状态查询，新注册不会再产生这种账号。 */
export function normalizeGPrincipal(raw: string): string | null {
  const value = raw.trim().toUpperCase();
  if (!/^G\d{17}[\dX]$/.test(value)) return null;
  const id = value.slice(1);
  return validBirthDate(id) && checksumOk(id) ? value : null;
}

/** 学生账号由「班级 姓名」生成：中间一个空格，登录时直接输入这一串。 */
export function studentPrincipal(className: string, name: string): string | null {
  const cls = (className || "").trim().replace(/\s+/g, " ");
  const n = (name || "").trim().replace(/\s+/g, " ");
  if (!cls || !n) return null;
  return `${cls} ${n}`;
}

/** 登录名规范化：中文账号合并多余空白；历史 G 账号统一大写；工号/admin 原样。 */
export function normalizeLoginPrincipal(raw: string): string {
  const value = raw.trim().replace(/\s+/g, " ");
  return /^[gG]/.test(value) ? value.toUpperCase() : value;
}
