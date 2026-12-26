import { IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";

const REGISTRATION_ROLES = ["student", "teacher"] as const;

/**
 * 注册口径（2026-11 起）：
 * - 学生：班级 + 姓名，账号由后端生成「班级 姓名」，G 前缀与身份证都不再用于学生。
 * - 教师：18 位身份证号码本身作为账号，不再带 G 前缀。
 * 历史 G 账号只做登录兼容，不参与新注册。
 */

/** 班级/教研组：学生填班级，教师填教研组，统一放这一个字段，便于审核表直接展示。 */
export class RegistrationProfileDto {
  @IsString()
  @Length(1, 50)
  name!: string;

  @IsIn(REGISTRATION_ROLES)
  role!: (typeof REGISTRATION_ROLES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(30)
  class_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  grade?: string;
}

export class RegisterDto {
  @IsIn(REGISTRATION_ROLES)
  role!: (typeof REGISTRATION_ROLES)[number];

  @IsString()
  @Length(1, 50)
  name!: string;

  @ValidateIf((o) => o.role === "teacher")
  @IsString()
  @Matches(/^\d{17}[\dXx]$/, { message: "账号应为 18 位身份证号码" })
  principal?: string;

  @ValidateIf((o) => o.role === "student")
  @IsString()
  @Length(1, 30)
  class_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  grade?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  confirm_password!: string;
}

/**
 * 查询注册状态用的凭据。
 *
 * V2.2（I 组）：这里的校验刻意做宽。
 *
 * 线上 BUG 表现是「查询注册状态一直提示参数校验失败」，根因有三：
 *   1. 全局 ValidationPipe 开了 forbidNonWhitelisted，前端多传一个字段就整条 400；
 *   2. class_name 的 @Length(1,30) 让「空字符串」直接失败；
 *   3. @ValidateIf 按身份切换字段，前端从教师切到学生时残留的身份字段会被判非法。
 *
 * 所以 DTO 只做「类型 + 长度上限」，必填与身份匹配放到 service 层做业务校验，
 * 这样用户拿到的一定是能看懂的业务提示，而不是笼统的「参数校验失败」。
 */
export class RegistrationCredentialsDto {
  @IsIn(REGISTRATION_ROLES)
  role!: (typeof REGISTRATION_ROLES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  principal?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  class_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(72)
  password?: string;
}

export class ResubmitRegistrationDto extends RegistrationCredentialsDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  grade?: string;
}
