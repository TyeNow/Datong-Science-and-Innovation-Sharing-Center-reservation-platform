import { Type } from "class-transformer";
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

/**
 * 学年格式：2026-2027。
 * 班级主表按「学年 + 班级名」唯一，学年写错会让同名班级散在两个学年里，
 * 所以在 DTO 层就把格式钉死，不等到入库失败再报错。
 */
const SCHOOL_YEAR_RE = /^\d{4}-\d{4}$/;

export class CreateClassDto {
  /** 班级全名，如「高一五班」 */
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name!: string;

  /** 年级，如 高一 / 高二 / 高三 */
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  grade!: string;

  /** 所属学年，如 2026-2027 */
  @IsString()
  @Matches(SCHOOL_YEAR_RE, { message: "学年格式应为 2026-2027" })
  school_year!: string;

  /** 同年级内的排序号 */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sort_no?: number;
}

export class UpdateClassDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  grade?: string;

  @IsOptional()
  @IsString()
  @Matches(SCHOOL_YEAR_RE, { message: "学年格式应为 2026-2027" })
  school_year?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sort_no?: number;
}

export class ListClassesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  school_year?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  grade?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  keyword?: string;
}
