/** 用户手机号的对外归一：空串会被前端当"有值"，必须统一成 null。 */
export function publicUserPhone(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return v || null;
}
