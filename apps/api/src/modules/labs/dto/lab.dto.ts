import { IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";

/** 新建实验室：名称与房间编码必填。 */
export class LabRequestDto {
  @IsString()
  name!: string;

  @IsString()
  room_code!: string;

  @IsOptional()
  @IsString()
  campus?: string;

  @IsOptional()
  @IsString()
  building?: string;

  @IsOptional()
  @IsString()
  room_no?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsIn(["open", "closed", "maintenance"])
  open_status?: "open" | "closed" | "maintenance";

  @IsOptional()
  @IsIn(["pending_verification", "verified"])
  verification_status?: "pending_verification" | "verified";

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  aliases?: string[];

  /** V2.2：学科（化学/物理/生物…）、学段（初中/高中）、指导老师姓名 */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  stage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  advisor_name?: string;
}

/** 局部更新：全部字段可选，后台单字段切换开放状态时不必回传整行。 */
export class LabPatchDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  room_code?: string;

  @IsOptional()
  @IsString()
  campus?: string;

  @IsOptional()
  @IsString()
  building?: string;

  @IsOptional()
  @IsString()
  room_no?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsIn(["open", "closed", "maintenance"])
  open_status?: "open" | "closed" | "maintenance";

  @IsOptional()
  @IsIn(["pending_verification", "verified"])
  verification_status?: "pending_verification" | "verified";

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  aliases?: string[];

  /** V2.2：学科（化学/物理/生物…）、学段（初中/高中）、指导老师姓名 */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  stage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  advisor_name?: string;
}
