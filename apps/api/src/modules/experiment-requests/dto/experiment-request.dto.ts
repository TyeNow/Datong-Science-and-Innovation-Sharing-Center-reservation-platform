import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";
import { REJECT_REASON_CODES, type RejectReasonCode } from "../../../common/constants/reject-reason";

export class CreateExperimentRequestDto {
  @IsUUID()
  lab_id!: string;

  /**
   * 教师/管理员代学生提交时必填；学生本人提交时忽略。
   * 服务层会再校验目标用户必须是 active 的 student。
   */
  @IsOptional()
  @IsUUID()
  student_id?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  period_ids!: string[];

  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsUUID()
  client_token!: string;

  /**
   * V2.2：学生选中的器材（v2_equipment_lab.id 数组），选填。
   * 提交时写进 v2_request_equipment 明细表做溯源；危险器材另需勾选安全知悉。
   */
  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  equipment_link_ids?: string[];

  /** 含危险标签器材时的安全知悉确认（B1d）。 */
  @IsOptional()
  @IsBoolean()
  safety_ack?: boolean;
}

export class ReviewExperimentDto {
  /** 六档结构化原因，进统计口径 */
  @IsIn(REJECT_REASON_CODES as unknown as string[])
  reason_code!: RejectReasonCode;

  /** 补充说明，可选，200 字以内 */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason_detail?: string;
}
