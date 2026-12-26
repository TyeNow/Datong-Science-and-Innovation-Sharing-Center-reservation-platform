import { IsArray, IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class HolidayRequestDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsString()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsIn(["holiday"])
  kind?: "holiday";
}

/** 批量录入：一行一条「YYYY-MM-DD 名称」，坏行在结果里单独列出。 */
export class HolidayBulkDto {
  @IsArray()
  @IsString({ each: true })
  lines!: string[];
}
