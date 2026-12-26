import { Type } from "class-transformer";
import { IsArray, IsIn, IsOptional, IsString, IsUUID, Length, ValidateNested } from "class-validator";

export class RosterRowDto {
  @IsString()
  @Length(1, 30)
  class_name!: string;

  @IsString()
  @Length(1, 50)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  grade?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class ImportRosterDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RosterRowDto)
  rows!: RosterRowDto[];

  /** replace 会先清空整张名单，用于换学期整批换名单。 */
  @IsOptional()
  @IsIn(["merge", "replace"])
  mode?: "merge" | "replace";
}

export class RosterBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["delete"])
  action!: "delete";
}
