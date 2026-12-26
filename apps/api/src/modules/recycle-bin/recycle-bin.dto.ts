import { ArrayMinSize, IsArray, IsString, MaxLength } from "class-validator";

export class RecycleBatchDeleteDto {
  /** 记录类型白名单，见 RECYCLE_MODULES */
  @IsString()
  module!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  ids!: string[];
}
