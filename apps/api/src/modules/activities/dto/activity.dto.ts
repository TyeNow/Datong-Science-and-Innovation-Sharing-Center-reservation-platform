import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export const ACTIVITY_VISIBILITIES = ["teacher", "student", "both"] as const;
export const ACTIVITY_STATUSES = ["draft", "published", "off_shelf"] as const;
export const ACTIVITY_STORAGE_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 创建/编辑活动通知。状态由专门的状态接口流转，不接受直接传 status。 */
export class SaveActivityNoticeDto {
  @IsString()
  @MinLength(2, { message: "标题至少 2 个字" })
  @MaxLength(200)
  title!: string;

  @IsString()
  @MinLength(1, { message: "正文不能为空" })
  content!: string;

  @IsIn(ACTIVITY_VISIBILITIES)
  visibility!: "teacher" | "student" | "both";

  @IsOptional()
  @IsISO8601()
  deadline_at?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(ACTIVITY_STORAGE_KEY_RE, { each: true, message: "附件键非法" })
  attachments?: string[];
}

export class ChangeStatusDto {
  @IsIn(ACTIVITY_STATUSES)
  status!: "draft" | "published" | "off_shelf";
}

/** 学生提交参赛信息。身份由登录态注入，不接受 student_id。 */
export class SubmitActivityDto {
  @IsString()
  @MinLength(1, { message: "请填写作品名称" })
  @MaxLength(200)
  work_title!: string;

  @IsString()
  @MinLength(1, { message: "请选择参赛方向" })
  @MaxLength(120)
  direction!: string;

  @IsString()
  @MinLength(5, { message: "作品说明至少 5 个字" })
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  contact?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(ACTIVITY_STORAGE_KEY_RE, { each: true, message: "附件键非法" })
  attachments?: string[];
}
