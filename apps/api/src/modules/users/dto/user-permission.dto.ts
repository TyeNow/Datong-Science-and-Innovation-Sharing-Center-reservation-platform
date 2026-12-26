import { IsArray, IsIn, IsOptional, IsUUID } from "class-validator";

/** 账号与权限设置页的批量动作。 */
export class UserPermissionBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["set_role", "enable", "disable", "revoke", "delete"])
  action!: "set_role" | "enable" | "disable" | "revoke" | "delete";

  /** action=set_role 时必填 */
  @IsOptional()
  @IsIn(["admin", "teacher", "student"])
  role?: "admin" | "teacher" | "student";
}
