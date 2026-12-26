import { AppError, Errors } from "./app-error";

type PgLike = {
  code?: string;
  constraint?: string;
  meta?: { target?: string[] | string; constraint?: string; driverAdapterError?: unknown };
  message?: string;
  detail?: string;
};

/**
 * Prisma 7 走 driver adapter 时，Postgres 的 SQLSTATE 与约束名不再平铺在 meta 上，
 * 而是包成 meta.driverAdapterError.cause.{originalCode, constraint:{fields}}。
 * 不展开这一层的话，所有唯一冲突都会掉进 500。此函数兼容两种形状。
 */
function flatten(err: unknown): { sqlstate?: string; target: string; detail: string } {
  const e = (err || {}) as PgLike;
  const adapter = (e.meta?.driverAdapterError || {}) as {
    cause?: {
      originalCode?: string;
      code?: string;
      detail?: string;
      originalMessage?: string;
      constraint?: { fields?: string[] | string; index?: string; name?: string } | string;
    };
  };
  const cause = adapter.cause;

  let target = "";
  const t = e.meta?.target;
  if (Array.isArray(t)) target = t.join(",");
  else if (typeof t === "string") target = t;
  target = target || e.constraint || e.meta?.constraint || "";

  // driver adapter 的约束名有三处落点：fields（数组）、index（唯一索引名），
  // 或直接就是字符串。旧代码只读 fields，像 notifications_dedupe_key_key 这种
  // 名字会整个丢失，于是唯一冲突掉进兜底、被误报成「资源冲突」。
  const rawConstraint = cause?.constraint;
  let fromCause = "";
  if (typeof rawConstraint === "string") fromCause = rawConstraint;
  else if (rawConstraint) {
    const f = rawConstraint.fields;
    fromCause =
      (Array.isArray(f) ? f.join(",") : f) || rawConstraint.index || rawConstraint.name || "";
  }
  if (fromCause) target = `${target},${fromCause}`;

  // P20xx 是 Prisma 的包裹码（如 P2023 = uuid 转换失败、P2010 = 裸 SQL 失败、
  // P2002 = 唯一冲突），"真实" SQLSTATE 只在 cause 上。
  // 不能用 /^[0-9A-Z]{5}$/ 判断——它会同时匹配 P2023，于是：
  //   - sqlstate 被赋成 "P2023"，永远拿不到 22P02；
  //   - 非法 uuid 传进 Prisma model 层时全部掉进 500，用户看到"服务器内部错误"。
  // 所以这里显式排除 P 开头的 Prisma 错误码，只认真正的 5 位 SQLSTATE。
  const raw = e.code || "";
  const isPrismaWrapper = /^P\d{4}$/.test(raw);
  const rawIsSqlstate = /^[0-9A-Z]{5}$/.test(raw) && !isPrismaWrapper;
  let sqlstate = rawIsSqlstate ? raw : cause?.originalCode || cause?.code;
  // cause 上如果也是 Prisma 包裹码，同样不能当 SQLSTATE 用。
  if (sqlstate && /^P\d{4}$/.test(sqlstate)) sqlstate = undefined;

  // 裸 SQL（$queryRaw / $executeRaw）失败时，Prisma 抛的是 P2010，
  // 真实的 PG SQLSTATE 与约束名只出现在**报文文本**里：
  //   Raw query failed. Code: `23505`. Message: `duplicate key value violates unique constraint "xxx"`
  // 不从报文里抠出来，所有裸 SQL 的唯一冲突 / 校验失败都会掉进 500。
  const message = e.message || "";
  if (!sqlstate || sqlstate === "P2010" || sqlstate === "P2039") {
    const codeInText = /Code:\s*`?([0-9A-Z]{5})`?/i.exec(message)?.[1];
    if (codeInText) sqlstate = codeInText;
  }

  const detail = e.detail || cause?.detail || cause?.originalMessage || "";
  // PG 原始报文里也带约束名：duplicate key value violates unique constraint "xxx"。
  // 报文可能在 detail 里，也可能在 message 里（裸 SQL 的情形）。
  const named =
    /(?:unique|exclusion) constraint "([^"]+)"/i.exec(detail)?.[1] ??
    /(?:unique|exclusion) constraint "([^"]+)"/i.exec(message)?.[1];
  if (named) target = `${target},${named}`;
  return { sqlstate, target: target.toLowerCase(), detail: detail || message };
}

function exclusionConstraint(detail: string): string {
  const m = /exclusion constraint "([^"]+)"/.exec(detail);
  return m ? m[1].toLowerCase() : "";
}

export function mapPgError(err: unknown): AppError | null {
  const e = err as PgLike;
  const { sqlstate, target, detail } = flatten(err);
  const msg = (e.message || "").toLowerCase();
  const excluded = exclusionConstraint(detail);

  // P2025：Prisma 模型层的「记录不存在」（update/delete 按主键没命中）。
  // 它不是数据库约束错误，没有 SQLSTATE，所以 flatten 取不到任何码；
  // 不显式处理的话会一路掉到兜底，变成 500「服务器内部错误」——
  // 而调用方只是传了一个不存在的 id，属于 404 的语义。
  if (e.code === "P2025") {
    return Errors.notFound("资源不存在或已被删除");
  }

  if (
    sqlstate === "23P01" ||
    excluded.includes("reservations_no_overlap") ||
    target.includes("reservations_no_overlap")
  ) {
    return Errors.occupancy();
  }
  if (sqlstate === "23505" || sqlstate === "P2002") {
    if (
      target.includes("labs_room_code") ||
      target.includes("room_code") ||
      msg.includes("labs_room_code")
    ) {
      return Errors.roomCodeExists();
    }
    if (target.includes("principal") || msg.includes("users_principal")) {
      return Errors.conflict("工号或学号已存在", "PRINCIPAL_EXISTS");
    }
    if (target.includes("enrollments_user_active")) {
      return Errors.alreadyEnrolled();
    }
    if (target.includes("enrollments_one_waitlisted")) {
      return Errors.courseFull();
    }
    if (
      target.includes("school_holidays_date") ||
      target.includes("date") && msg.includes("school_holidays")
    ) {
      return Errors.conflict("同一日期已存在", "HOLIDAY_DATE_EXISTS");
    }
    if (target.includes("idempotency")) {
      return null;
    }
    if (target.includes("notifications_dedupe") || target.includes("dedupe_key")) {
      return null;
    }
    if (target.includes("reservation_period_slots_unique") ||
      msg.includes("reservation_period_slots")
    ) {
      return Errors.occupancy();
    }
    // 自建量规：同名 + 同版本号只能有一条（同名不同版本是允许的）。
    if (target.includes("v2_custom_rubrics")) {
      return Errors.conflict("同名量规已存在该版本号，请换一个版本号", "RUBRIC_VERSION_EXISTS");
    }
    return Errors.conflict("资源冲突");
  }
  if (sqlstate === "23514") {
    if (target.includes("reservations_range_valid")) {
      return Errors.validation("时段无效");
    }
    return Errors.validation("数据校验失败");
  }
  // 22P02：把乱码塞进 ::uuid / ::int / ::date 之类的转换。属于调用方传参错误，
  // 不应暴露成 500，也不应把原始 SQL 片段塞进 message。
  if (sqlstate === "22P02" || sqlstate === "22007" || sqlstate === "22008") {
    return Errors.validation("参数中含有无法识别的编号、日期或数值");
  }
  // 22001：字符超出列宽；23503：外键引用了不存在的记录。
  if (sqlstate === "22001") return Errors.validation("内容过长，请精简后重试");
  if (sqlstate === "23503") return Errors.validation("关联的记录不存在或已被删除");
  if (sqlstate === "23502") return Errors.validation("缺少必填内容");
  return null;
}
