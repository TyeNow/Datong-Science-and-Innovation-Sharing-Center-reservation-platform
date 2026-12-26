import { normalizeGPrincipal, normalizeLoginPrincipal } from "../../src/common/utils/g-principal";

describe("G 账号", () => {
  it("接受合法账号并统一大小写", () => {
    expect(normalizeGPrincipal(" g11010519491231002x ")).toBe("G11010519491231002X");
  });

  it("拒绝错误校验码", () => {
    expect(normalizeGPrincipal("G110105194912310021")).toBeNull();
  });

  it("拒绝不存在的出生日期", () => {
    expect(normalizeGPrincipal("G11010520260230002X")).toBeNull();
  });

  it("拒绝非 G 前缀和非 18 位身份证", () => {
    expect(normalizeGPrincipal("T11010519491231002X")).toBeNull();
    expect(normalizeGPrincipal("G123456")).toBeNull();
  });

  it("登录仅规范化 G 账号，不改变旧账号", () => {
    expect(normalizeLoginPrincipal("g11010519491231002x")).toBe("G11010519491231002X");
    expect(normalizeLoginPrincipal(" admin ")).toBe("admin");
    expect(normalizeLoginPrincipal("123456")).toBe("123456");
  });
});
