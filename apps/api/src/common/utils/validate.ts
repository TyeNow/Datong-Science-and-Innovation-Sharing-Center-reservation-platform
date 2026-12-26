import { Errors } from "../errors/app-error";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/**
 * 路径 / 查询里的 id 必须先是合法 UUID。
 * 以前直接拼进 `${id}::uuid`，任意乱码都会让 Postgres 抛 22P02，
 * 全局过滤器只能当成 500 返回；这里提前收敛成 400。
 */
export function requireUuid(v: unknown, label = "ID"): string {
  if (!isUuid(v)) throw Errors.validation(`${label}格式不正确`);
  return v as string;
}

/** 可选 UUID 过滤参数：留空返回 undefined，非法值报 400 而不是 500。 */
export function optionalUuid(v: unknown, label = "ID"): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  return requireUuid(v, label);
}

/** 枚举白名单：避免把任意字符串塞进 enum 字段导致数据库报错。 */
export function pickEnum<T extends string>(
  v: unknown,
  allowed: readonly T[],
  label: string,
): T | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v);
  if (!allowed.includes(s as T)) throw Errors.validation(`未知的${label}：${s.slice(0, 40)}`);
  return s as T;
}

/** 安全的 YYYY-MM-DD，非法输入直接忽略而不是生成 Invalid Date。 */
export function safeDate(v: unknown): string | undefined {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return undefined;
  return v;
}

/** 与数据库 to_char(now(),'YYYY-MM-DD') 对齐的本地日历日，避免 UTC 跨日误差。 */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
