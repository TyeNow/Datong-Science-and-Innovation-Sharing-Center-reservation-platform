import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";

export class CreateReservationDto {
  @IsUUID()
  lab_id!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  period_ids!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;

  /** 管理员代学生/教师预约时指定预约归属；不传则为操作者本人。 */
  @IsOptional()
  @IsUUID()
  on_behalf_of_user_id?: string;

  /** 管理员内部备注，不展示给归属账号，只进审核时间线。 */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  admin_note?: string;

  @IsUUID()
  client_token!: string;
}

/**
 * 驳回理由口径历史上前后端不一致：前端六档 code、后端四档大写枚举、
 * 以及中文标签三种写法都出现过，导致驳回接口长期 400。
 * 这里把三种写法全部接受，由 service 归一化成统一的六档 code 再落库。
 */
export const REVIEW_REASON_VALUES = [
  "safety",
  "materials",
  "equipment",
  "time_conflict",
  "procedure",
  "other",
  "TIME_CONFLICT",
  "SAFETY_REJECT",
  "RESOURCE_UNAVAILABLE",
  "OTHER",
  "安全风险",
  "材料试剂不足",
  "仪器设备不可用",
  "时段冲突",
  "实验方案不完整",
  "其他",
];

/** 加入候补队列（V2.9.5）：时段被占满时排队，释放后 FIFO 转正。 */
export class CreateWaitlistDto {
  @IsUUID()
  lab_id!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  period_ids!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;

  @IsOptional()
  @IsUUID()
  on_behalf_of_user_id?: string;

  @IsUUID()
  client_token!: string;
}

export class ReservationReviewDto {
  @IsOptional()
  @IsIn(REVIEW_REASON_VALUES)
  reason?: string;

  /** 新前端优先使用 reason_code / reason_detail，与六档口径一致。 */
  @IsOptional()
  @IsIn(REVIEW_REASON_VALUES)
  reason_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason_detail?: string;
}

export class AdminCancelDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class UpdateRemarkDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remark?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  admin_note?: string;
}

export class BatchReviewDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  ids!: string[];

  @IsIn(["approve", "reject", "cancel", "complete", "delete"])
  action!: string;

  @IsOptional()
  @IsIn(REVIEW_REASON_VALUES)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason_detail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  cancel_reason?: string;
}

export class AdminCancelQueryDto {
  @IsOptional()
  @IsString()
  confirm?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}
