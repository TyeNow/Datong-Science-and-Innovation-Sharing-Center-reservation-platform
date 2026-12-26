import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from "class-validator";

export class CreateCourseDto {
  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsUUID()
  lab_id!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  course_date!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  period_ids!: string[];

  @IsString()
  signup_open_at!: string;

  @IsString()
  signup_close_at!: string;

  @IsInt()
  @Min(1)
  capacity!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  version?: number;
}

export class PublishCourseDto {
  @IsUUID()
  client_token!: string;
}

export class EnrollDto {
  @IsUUID()
  client_token!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
