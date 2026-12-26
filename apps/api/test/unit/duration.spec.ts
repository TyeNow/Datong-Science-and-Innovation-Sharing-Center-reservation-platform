import { jwtExpiresInSeconds, parseDurationMs } from "../../src/common/utils/duration";

describe("parseDurationMs", () => {
  it("parses the units used by JWT_EXPIRES_IN", () => {
    expect(parseDurationMs("500ms")).toBe(500);
    expect(parseDurationMs("45s")).toBe(45_000);
    expect(parseDurationMs("30m")).toBe(1_800_000);
    expect(parseDurationMs("8h")).toBe(28_800_000);
    expect(parseDurationMs("7d")).toBe(604_800_000);
  });

  it("tolerates surrounding whitespace", () => {
    expect(parseDurationMs("  2h  ")).toBe(7_200_000);
  });

  it("throws instead of silently falling back on bad input", () => {
    // 静默回退会让线上 token 寿命和配置不符，且没人会发现
    expect(() => parseDurationMs("")).toThrow(/格式非法/);
    expect(() => parseDurationMs("8")).toThrow(/格式非法/);
    expect(() => parseDurationMs("8H")).toThrow(/格式非法/);
    expect(() => parseDurationMs("abc")).toThrow(/格式非法/);
    expect(() => parseDurationMs("-5h")).toThrow(/格式非法/);
    expect(() => parseDurationMs("0h")).toThrow(/正整数/);
    expect(() => parseDurationMs("1.5h")).toThrow(/格式非法/);
  });
});

describe("jwtExpiresInSeconds", () => {
  it("defaults to 8 hours when env is absent", () => {
    expect(jwtExpiresInSeconds(undefined as unknown as string)).toBe(28_800);
    expect(jwtExpiresInSeconds("")).toBe(28_800);
  });

  it("converts to whole seconds", () => {
    expect(jwtExpiresInSeconds("45m")).toBe(2_700);
    expect(jwtExpiresInSeconds("1500ms")).toBe(1);
  });

  it("rejects sub-second durations that would round to zero", () => {
    expect(() => jwtExpiresInSeconds("500ms")).toThrow(/不能小于 1 秒/);
  });
});
