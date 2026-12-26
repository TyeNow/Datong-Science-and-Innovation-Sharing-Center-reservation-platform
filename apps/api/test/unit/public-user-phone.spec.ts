import { publicUserPhone } from "../../src/modules/users/public-user";

/**
 * 手机号是管理员录入的核对凭据，不是显示名。
 * 空串必须归一成 null：前端按 null 判断"未录"，空串会让整列看起来有值。
 */
describe("publicUserPhone", () => {
  it("去掉首尾空格", () => {
    expect(publicUserPhone(" 13900000001 ")).toBe("13900000001");
  });

  it("空串与 undefined 都归一为 null", () => {
    expect(publicUserPhone("")).toBeNull();
    expect(publicUserPhone(undefined)).toBeNull();
    expect(publicUserPhone(null)).toBeNull();
  });
});
