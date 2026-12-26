import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { FEEDBACK_CATEGORY_KEYS, FEEDBACK_STATUS_KEYS } from "../feedback-presets";

/** 教师 / 学生提交反馈。身份由登录态注入，不接受 user_id，杜绝冒名。 */
export class CreateFeedbackDto {
  @IsOptional()
  @IsIn(FEEDBACK_CATEGORY_KEYS)
  category?: string;

  @IsString()
  @MinLength(2, { message: "标题至少 2 个字" })
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(5, { message: "内容至少 5 个字" })
  @MaxLength(4000)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contact?: string;
}

/** 管理员回复；回复后默认置为「已回复」，也可显式指定状态。 */
export class ReplyFeedbackDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  reply!: string;

  @IsOptional()
  @IsIn(["processing", "resolved", "closed"])
  status?: string;
}

export class UpdateFeedbackStatusDto {
  @IsIn(FEEDBACK_STATUS_KEYS)
  status!: string;
}
