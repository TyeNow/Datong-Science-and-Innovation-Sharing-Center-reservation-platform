import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

export class LoginDto {
  @IsString()
  principal!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsString()
  device_id?: string;
}

export class ChangePasswordDto {
  @IsString()
  old_password!: string;

  @IsString()
  // 与注册口径统一为 8–72 位：改密是自动审批账号的必经路径，
  // 这里若放宽松到 6 位，等于给强密码策略开了一个后门。
  @MinLength(8)
  @MaxLength(72)
  new_password!: string;

  /**
   * 教师首次改密时选择的任教班级。
   *
   * 这里声明成选填、真正的必填判断放在 service 层：
   * 「教师没有归属记录时必填」是按角色条件成立的规则，
   * DTO 表达不了，而管理员与学生改密时又不该被这条规则拦住。
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID("all", { each: true })
  class_ids?: string[];
}
