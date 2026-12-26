import { IsArray, IsIn, IsUUID } from "class-validator";

/** 后台列表的批量动作。逐条执行、单行失败不影响其余，返回逐条结果便于前端提示。 */
export class LabBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["open", "close", "maintenance", "verify", "delete"])
  action!: "open" | "close" | "maintenance" | "verify" | "delete";
}
