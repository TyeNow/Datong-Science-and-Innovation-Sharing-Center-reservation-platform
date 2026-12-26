import { IsArray, IsInt, IsOptional, IsString, IsUUID, Matches, Min } from "class-validator";

export class PeriodRequestDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  sort_no?: number;

  @IsString()
  @Matches(/^[0-9]{2}:[0-9]{2}$/)
  starts_local!: string;

  @IsString()
  @Matches(/^[0-9]{2}:[0-9]{2}$/)
  ends_local!: string;
}

/** 局部更新：PATCH 只带要改的字段，不能沿用 create 的全字段必填校验。 */
export class PeriodPatchDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  sort_no?: number;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{2}:[0-9]{2}$/)
  starts_local?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{2}:[0-9]{2}$/)
  ends_local?: string;
}

/** 后台节次目录的批量删除。 */
export class PeriodBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];
}
