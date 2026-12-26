import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

/** 管理员驳回昵称申请：必须写明原因，学生要能看到为什么没通过。 */
export class RejectNicknameDto {
  @IsString()
  @MinLength(1, { message: "请填写驳回原因" })
  @MaxLength(200, { message: "驳回原因最多 200 字" })
  reason!: string;
}

/** 昵称审核列表筛选。 */
export class NicknameReviewQueryDto {
  @IsOptional()
  @IsString()
  status?: string;
}
