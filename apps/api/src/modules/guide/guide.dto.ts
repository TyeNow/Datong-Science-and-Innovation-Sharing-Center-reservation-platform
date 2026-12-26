import { IsIn, IsObject, IsOptional, IsString, Length, MaxLength } from "class-validator";

/** 保存一条教程文案：面板说明或角色上手文案。 */
export class SaveGuideContentDto {
  @IsIn(["panel", "role"])
  scope!: "panel" | "role";

  @IsString()
  @Length(1, 64)
  key!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  role?: string;

  /** 结构随 scope 变化：panel 为 { what, how[], tip }，role 为 { intro, firstSteps[], faq[] }。 */
  @IsObject()
  content!: Record<string, unknown>;
}
