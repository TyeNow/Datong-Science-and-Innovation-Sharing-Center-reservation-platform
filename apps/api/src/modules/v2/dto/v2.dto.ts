import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class CreateProjectDto {
  @IsString()
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  class_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  school_year?: string;

  @IsOptional()
  @IsString()
  advisor_user_id?: string;

  @IsOptional()
  @IsArray()
  member_ids?: string[];
}

export class UpdateProjectDto {
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @IsOptional() @IsIn(["active", "archived", "closed"]) status?: string;
  @IsOptional() @IsString() advisor_user_id?: string;
}

export class RelayProjectDto {
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
}

export class CreateRecordDto {
  @IsOptional() @IsString() @MaxLength(4000) question?: string;
  @IsOptional() @IsString() @MaxLength(4000) hypothesis?: string;
  @IsOptional() @IsString() @MaxLength(8000) plan?: string;
  @IsOptional() @IsString() @MaxLength(4000) failure_note?: string;
  @IsOptional() @IsString() @MaxLength(4000) iteration_note?: string;
  @IsOptional() @IsString() @MaxLength(4000) reflection?: string;
  @IsOptional() @IsDateString() happened_at?: string;
  @IsOptional() @IsString() lab_id?: string;
}

export class UpdateRecordDto extends CreateRecordDto {}

/** 三方评分：身份合法性由 service 按登录态再校验一次，前端说了不算。 */
export class CreateAssessmentDto {
  @IsString()
  record_id!: string;

  @IsIn(["teacher", "self", "peer"])
  assessor_role!: string;

  @IsOptional()
  @IsIn(["pre", "post", "process"])
  round?: string;

  @IsObject()
  dimension_scores!: Record<string, string>;

  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
  @IsOptional() @IsString() @MaxLength(16) school_year?: string;
  @IsOptional() @IsString() rubric_id?: string;
}

export class CreateScaleDto {
  @IsString() student_id!: string;
  @IsIn(["pre", "post"]) round!: string;
  @IsString() @MaxLength(64) instrument!: string;
  @IsObject() dimension_scores!: Record<string, number>;
  @IsOptional() @IsInt() @Min(0) @Max(1000) raw_total?: number;
  @IsOptional() @IsDateString() administered_at?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsString() @MaxLength(16) school_year?: string;
}

export class CreateStatDto {
  @IsOptional() @IsString() @MaxLength(16) school_year?: string;
  @IsString() @MaxLength(8) term!: string;
  @IsOptional() @IsString() @MaxLength(64) class_name?: string;
  @IsOptional() @IsInt() @Min(0) experiment_count?: number;
  @IsOptional() @IsInt() @Min(0) student_participation_count?: number;
  @IsOptional() @IsInt() @Min(0) exhibition_count?: number;
}

export class CreateCobuildDto {
  @IsIn(["topic", "plan", "failure_note", "knowledge"])
  post_type!: string;

  @IsString() @MaxLength(160) title!: string;
  @IsOptional() @IsString() @MaxLength(8000) body?: string;
  @IsOptional() @IsString() @MaxLength(64) display_name?: string;
  @IsOptional() @IsString() project_id?: string;
  @IsOptional() @IsArray() attachments?: unknown[];
}

export class ReviewCobuildDto {
  @IsIn(["approve", "reject"]) action!: string;
}

export class CreateShareDto {
  @IsOptional() @IsString() student_id?: string;
  @IsOptional() @IsString() @MaxLength(16) school_year?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) expires_in_days?: number;
}

/** 小程序随手记：字段全部可选，但至少要有内容；没有课题时自动建「随手记」课题。 */
export class QuickRecordDto {
  @IsOptional() @IsString() project_id?: string;
  @IsOptional() @IsString() @MaxLength(4000) question?: string;
  @IsOptional() @IsString() @MaxLength(4000) hypothesis?: string;
  @IsOptional() @IsString() @MaxLength(8000) plan?: string;
  @IsOptional() @IsString() @MaxLength(4000) failure_note?: string;
  @IsOptional() @IsString() @MaxLength(4000) iteration_note?: string;
  @IsOptional() @IsString() @MaxLength(4000) reflection?: string;
}
