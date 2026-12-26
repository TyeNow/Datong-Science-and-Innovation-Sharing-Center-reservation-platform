import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";

const ROLES = ["admin", "teacher", "student"] as const;

export class CreateUserDto {
  @IsString()
  principal!: string;

  @IsString()
  name!: string;

  @IsIn(ROLES)
  role!: (typeof ROLES)[number];

  @IsOptional()
  @IsString()
  @MinLength(6)
  initial_password?: string;

  /** 学生班级或教师教研组 */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  class_name?: string;

  /** 小程序手机号登录的身份凭据，可后补 */
  @IsOptional()
  @Matches(/^1\d{10}$/, { message: "手机号应为 11 位" })
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  grade?: string;
}

export class ImportUserRowDto {
  @IsString()
  principal!: string;

  @IsString()
  name!: string;

  @IsIn(ROLES)
  role!: (typeof ROLES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(30)
  class_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  grade?: string;
}

export class ImportUsersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImportUserRowDto)
  rows!: ImportUserRowDto[];
}

export class RejectRegistrationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  reason!: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(ROLES)
  role?: (typeof ROLES)[number];

  @IsOptional()
  @IsIn(["active", "disabled"])
  status?: "active" | "disabled";

  @IsOptional()
  @IsString()
  @MinLength(6)
  reset_password?: string;

  @IsOptional()
  @IsBoolean()
  force_revoke?: boolean;

  /**
   * 把学生挂到某个班级主表记录上（管理员在「账号与权限」里设置）。
   *
   * class_id 才是学生班级归属的权威事实 —— users.class_name 只是写入时的快照，
   * 供历史表按名字对齐。没有这个入口的话，新建学生永远只有 class_name 字符串，
   * 「老师只看本班学生」这条筛选对新学生就是死的。
   *
   * 传空串表示解除班级归属。
   */
  @IsOptional()
  @IsString()
  class_id?: string;

  /** 补录或修改手机号（小程序微信登录靠它核对身份），传空串表示清空 */
  @IsOptional()
  @IsString()
  phone?: string;
}
