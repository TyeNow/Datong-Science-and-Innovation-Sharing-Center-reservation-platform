export function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

export const jwtSecret = () => process.env.JWT_SECRET || "dev-only-change-me";
export const corsOrigins = (): string[] =>
  (process.env.CORS_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** 微信小程序凭据。未配置时 /auth/wx/* 明确报"未启用"，而不是抛 500。 */
export const wxCredentials = (): { appId: string; appSecret: string } | null => {
  const appId = process.env.WX_APPID?.trim();
  const appSecret = process.env.WX_SECRET?.trim();
  return appId && appSecret ? { appId, appSecret } : null;
};
