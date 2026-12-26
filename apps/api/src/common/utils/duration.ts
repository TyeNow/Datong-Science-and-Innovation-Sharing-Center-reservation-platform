/**
 * 时长解析：把 "8h" / "30m" / "7d" / "45s" / "500ms" 解析为毫秒。
 *
 * 为什么不用 `ms` 包或直接把字符串交给 @nestjs/jwt：
 * jsonwebtoken 的 `expiresIn` 类型是 `number | StringValue`（模板字面量联合），
 * 直接传 `string` 过不了 tsc。这里统一解析成秒数传入，非法输入立即抛错，
 * 不静默回退到默认值——静默回退会让线上 token 寿命与配置不符且难以察觉。
 */
const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationMs(raw: string): number {
  const value = raw.trim();
  const matched = /^(\d+)(ms|s|m|h|d)$/.exec(value);
  if (!matched) {
    throw new Error(`时长格式非法：「${raw}」，应形如 30m / 8h / 7d`);
  }
  const amount = Number(matched[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`时长必须为正整数：「${raw}」`);
  }
  return amount * UNIT_MS[matched[2]];
}

/** JWT 过期时间（秒）。供 JwtModule.signOptions.expiresIn 使用。 */
export function jwtExpiresInSeconds(raw?: string): number {
  const value = raw?.trim() || process.env.JWT_EXPIRES_IN?.trim() || "8h";
  const seconds = Math.floor(parseDurationMs(value) / 1000);
  if (seconds <= 0) {
    throw new Error(`JWT_EXPIRES_IN 不能小于 1 秒：「${value}」`);
  }
  return seconds;
}
