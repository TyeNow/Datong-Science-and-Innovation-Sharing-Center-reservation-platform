import { checkPrincipal, principalRange } from "../../src/common/utils/principal-rule";

describe("principalRange", () => {
  it("teacher defaults to 6-8 digits, student to 8-12", () => {
    expect(principalRange("teacher")).toEqual({ min: 6, max: 8 });
    expect(principalRange("student")).toEqual({ min: 8, max: 12 });
  });

  it("admin is exempt so the bootstrap admin can exist", () => {
    expect(principalRange("admin")).toBeNull();
  });

  it("reads overrides from env", () => {
    process.env.PRINCIPAL_TEACHER_MIN = "5";
    process.env.PRINCIPAL_TEACHER_MAX = "9";
    expect(principalRange("teacher")).toEqual({ min: 5, max: 9 });
    delete process.env.PRINCIPAL_TEACHER_MIN;
    delete process.env.PRINCIPAL_TEACHER_MAX;
  });

  it("ignores nonsense env values instead of producing an unusable range", () => {
    process.env.PRINCIPAL_STUDENT_MIN = "abc";
    expect(principalRange("student")).toEqual({ min: 8, max: 12 });
    delete process.env.PRINCIPAL_STUDENT_MIN;
  });
});

describe("checkPrincipal", () => {
  it("accepts normal numbers within range", () => {
    expect(checkPrincipal("teacher", "123456")).toEqual({ ok: true });
    expect(checkPrincipal("student", "20260101")).toEqual({ ok: true });
    expect(checkPrincipal("admin", "admin")).toEqual({ ok: true });
  });

  it("rejects out-of-range lengths", () => {
    const short = checkPrincipal("teacher", "12345");
    expect(short.ok).toBe(false);
    expect(short).toMatchObject({ reason: "PRINCIPAL_LENGTH_6_8" });

    const long = checkPrincipal("student", "2026010112345");
    expect(long.ok).toBe(false);
    expect(long).toMatchObject({ reason: "PRINCIPAL_LENGTH_8_12" });
  });

  it("rejects non-digits, including mixed and spaced values", () => {
    expect(checkPrincipal("student", "2026A101")).toMatchObject({
      reason: "PRINCIPAL_NOT_NUMERIC",
    });
    expect(checkPrincipal("student", "2026 0101")).toMatchObject({
      reason: "PRINCIPAL_NOT_NUMERIC",
    });
  });

  it("rejects empty input", () => {
    expect(checkPrincipal("teacher", "   ")).toMatchObject({ reason: "EMPTY_PRINCIPAL" });
  });

  it("trims before checking", () => {
    expect(checkPrincipal("teacher", "  123456  ")).toEqual({ ok: true });
  });
});
