import { createHash } from "crypto";

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function requestHash(method: string, path: string, body: unknown, tokenKey = "client_token"): string {
  const clone = { ...(body as Record<string, unknown>) };
  delete clone[tokenKey];
  return sha256(`${method.toUpperCase()} ${path}\n${canonicalJson(clone)}`);
}
