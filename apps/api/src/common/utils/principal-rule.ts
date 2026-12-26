/**
 * 工号 / 学号格式规则。
 *
 * 口径（2026-10 项目总监确认）：
 * - 教师工号：6-8 位纯数字
 * - 学生学号：8-12 位纯数字
 * - 管理员账号（如 admin）不走此规则，否则系统自举的管理员建不出来
 *
 * 数值可用环境变量覆盖，避免学校调整编码规则时改代码：
 *   PRINCIPAL_TEACHER_MIN / PRINCIPAL_TEACHER_MAX
 *   PRINCIPAL_STUDENT_MIN / PRINCIPAL_STUDENT_MAX
 */
export type PrincipalRole = "admin" | "teacher" | "student";

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

export function principalRange(role: PrincipalRole): { min: number; max: number } | null {
  if (role === "admin") return null;
  if (role === "teacher") {
    return {
      min: intFromEnv("PRINCIPAL_TEACHER_MIN", 6),
      max: intFromEnv("PRINCIPAL_TEACHER_MAX", 8),
    };
  }
  return {
    min: intFromEnv("PRINCIPAL_STUDENT_MIN", 8),
    max: intFromEnv("PRINCIPAL_STUDENT_MAX", 12),
  };
}

export function checkPrincipal(
  role: PrincipalRole,
  principal: string,
): { ok: true } | { ok: false; reason: string } {
  const value = (principal ?? "").trim();
  if (value.length === 0) return { ok: false, reason: "EMPTY_PRINCIPAL" };
  const range = principalRange(role);
  if (!range) return { ok: true };
  if (!/^\d+$/.test(value)) {
    return { ok: false, reason: "PRINCIPAL_NOT_NUMERIC" };
  }
  if (value.length < range.min || value.length > range.max) {
    return {
      ok: false,
      reason: `PRINCIPAL_LENGTH_${range.min}_${range.max}`,
    };
  }
  return { ok: true };
}
