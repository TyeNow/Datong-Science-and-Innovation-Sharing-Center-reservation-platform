/**
 * OpenAPI 文档接入 · 鉴权与元信息测试
 *
 * 生产环境的 Swagger UI / JSON 是静态中间件，不走全局 JwtAuthGuard，
 * 必须自己加 Basic Auth，否则接口结构对公网裸奔。这里把判定逻辑抽成纯函数验证。
 */
import {
  DOCS_BASIC_USER,
  buildDocsCredentials,
  verifyDocsCredentials,
  docsAuthEnabled,
  OPENAPI_META,
} from "../../src/common/swagger/swagger-setup";

describe("OpenAPI 文档鉴权", () => {
  it("生产环境启用 Basic Auth，非生产放行", () => {
    expect(docsAuthEnabled("production")).toBe(true);
    expect(docsAuthEnabled("test")).toBe(false);
    expect(docsAuthEnabled("development")).toBe(false);
    expect(docsAuthEnabled(undefined)).toBe(false);
  });

  it("凭证由密钥派生，用户名固定为 api-docs，密码非空且非明文密钥", () => {
    const c = buildDocsCredentials("super-secret-csrf-key-value-123456");
    expect(c.user).toBe(DOCS_BASIC_USER);
    expect(c.password).toBeTruthy();
    expect(c.password).not.toContain("super-secret");
  });

  it("相同密钥派生结果稳定，不同密钥结果不同", () => {
    const a = buildDocsCredentials("key-aaaaaaaaaaaaaaaaaaaaaaaa");
    const b = buildDocsCredentials("key-aaaaaaaaaaaaaaaaaaaaaaaa");
    const c = buildDocsCredentials("key-bbbbbbbbbbbbbbbbbbbbbbbb");
    expect(a.password).toBe(b.password);
    expect(a.password).not.toBe(c.password);
  });

  it("正确凭证放行，错误用户名/密码/缺失一律拒绝", () => {
    const expected = buildDocsCredentials("my-csrf-secret-abcdefghijklmnop");
    expect(verifyDocsCredentials(`Basic ${Buffer.from(`${expected.user}:${expected.password}`).toString("base64")}`, expected)).toBe(true);
    expect(verifyDocsCredentials(`Basic ${Buffer.from(`wrong:${expected.password}`).toString("base64")}`, expected)).toBe(false);
    expect(verifyDocsCredentials(`Basic ${Buffer.from(`${expected.user}:wrongpass`).toString("base64")}`, expected)).toBe(false);
    expect(verifyDocsCredentials(undefined, expected)).toBe(false);
    expect(verifyDocsCredentials("Bearer abc", expected)).toBe(false);
    expect(verifyDocsCredentials("Basic !!!not-base64", expected)).toBe(false);
  });

  it("元信息含 bearer + kiosk 两种安全方案与统一前缀", () => {
    expect(OPENAPI_META.title).toContain("科创");
    expect(OPENAPI_META.version).toBeTruthy();
    expect(OPENAPI_META.securitySchemes).toEqual(
      expect.arrayContaining(["bearerAuth", "kioskSession"]),
    );
    expect(OPENAPI_META.pathPrefix).toBe("/api/v1");
    expect(OPENAPI_META.docsPath).toBe("api/v1/docs");
  });
});
