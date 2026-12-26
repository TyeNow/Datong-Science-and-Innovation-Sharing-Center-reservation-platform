import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsString } from "class-validator";
import { HAZARD_KEYS } from "../hazard-presets";

/** 实验室安全隐患标注：只允许从平台预设清单里选择，杜绝任意字符串注入。 */
export class LabHazardsDto {
  @IsArray()
  @ArrayMaxSize(20, { message: "最多选择 20 项安全隐患" })
  @ArrayUnique({ message: "安全隐患不能重复" })
  @IsString({ each: true })
  @IsIn(HAZARD_KEYS, { each: true, message: "存在未登记的安全隐患类型" })
  hazards!: string[];
}
