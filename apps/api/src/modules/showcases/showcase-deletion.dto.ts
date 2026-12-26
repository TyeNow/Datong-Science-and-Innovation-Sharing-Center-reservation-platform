import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

/** 学生发起成果删除申请：只带成果 id 与理由，其余字段一律不接。 */
export class CreateDeletionRequestDto {
  @IsUUID("4")
  showcase_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

/** 审核：通过 / 驳回，可附一句审核意见。 */
export class ReviewDeletionRequestDto {
  @IsIn(["approve", "reject"])
  action!: "approve" | "reject";

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
