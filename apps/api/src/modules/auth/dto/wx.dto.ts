import { IsString, Length, Matches, MaxLength, MinLength } from "class-validator";

export class WxCodeDto {
  /** wx.login 拿到的 code，5 分钟内有效且只能用一次 */
  @IsString()
  @Length(4, 128)
  code!: string;
}

export class WxBindDto extends WxCodeDto {
  /** getPhoneNumber 需要企业主体小程序；开发期允许直接填 11 位手机号 */
  @IsString()
  @Matches(/^1\d{10}$/)
  phone!: string;
}

/**
 * 2026-11 起新注册的学生账号是「班级 姓名」、教师账号是 18 位身份证号，
 * 两者都不带手机号，手机号绑定路径对他们无效。改用账号 + 密码自证身份后绑定。
 */
export class WxBindAccountDto extends WxCodeDto {
  @IsString()
  @Length(1, 80)
  principal!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password!: string;
}
