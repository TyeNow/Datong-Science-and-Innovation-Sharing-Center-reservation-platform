import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

/** 注册审核列表的批量动作：通过 / 驳回 / 删除。 */
export class RegistrationBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["approve", "reject", "delete"])
  action!: "approve" | "reject" | "delete";

  /** 批量驳回时统一写入的驳回原因。 */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
