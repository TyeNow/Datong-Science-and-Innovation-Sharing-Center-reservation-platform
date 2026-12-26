import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

/** 学生发起「申请公开」时可附一句说明。 */
export class RequestPublicDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/**
 * 审核学生成果的公开申请。
 *
 * visibility 不传就是 school_only —— 审核人没表态时，不主动把学生成果推到更广的范围。
 */
export class ReviewPublicDto {
  @IsIn(["approve", "reject"])
  action!: "approve" | "reject";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsIn(["school_only", "campus_network_readonly", "internet_public"])
  visibility?: "school_only" | "campus_network_readonly" | "internet_public";
}
