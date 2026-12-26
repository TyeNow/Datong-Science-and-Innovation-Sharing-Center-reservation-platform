import * as fs from "fs";
import * as path from "path";

/**
 * 密码策略一致性契约（安全加固回归锁）
 *
 * 背景：注册要求 8–72 位，但改密 DTO 曾是 6 位、前端表单也是 6 位，
 * 等于给「自动审批账号首次强制改密」开了一个弱口令后门。
 * 本测试锁定两端口径一致，防止任何一方回退。
 */
const SRC = path.resolve(__dirname, "../../src");

function read(rel: string): string {
  return fs.readFileSync(path.join(SRC, rel), "utf8");
}

describe("密码策略一致性", () => {
  it("改密 DTO 的新密码下限与注册一致（8 位）", () => {
    const loginDto = read("modules/auth/dto/login.dto.ts");
    const regDto = read("modules/auth/dto/registration.dto.ts");

    // 装饰器写在字段声明上方，取字段前 120 字符作为校验块。
    const newIdx = loginDto.indexOf("new_password!");
    const regIdx = regDto.indexOf("password!");
    const newPwdBlock = [loginDto.slice(Math.max(0, newIdx - 120), newIdx)];
    const regPwdBlock = [regDto.slice(Math.max(0, regIdx - 120), regIdx)];

    expect(newPwdBlock).not.toBeNull();
    expect(regPwdBlock).not.toBeNull();
    // 两处都必须出现 MinLength(8)
    expect(newPwdBlock![0]).toContain("MinLength(8)");
    expect(regPwdBlock![0]).toContain("MinLength(8)");
    expect(newPwdBlock![0]).toContain("MaxLength(72)");
  });

  it("前端改密表单的新密码门槛与后端一致（8 位）", () => {
    const page = fs.readFileSync(
      path.resolve(__dirname, "../../../web/src/components/ChangePassword.tsx"),
      "utf8",
    );
    expect(page).toContain("new_password.length < 8");
    expect(page).toContain("至少 8 位");
  });
});
