import { IsArray, IsIn, IsUUID } from "class-validator";

export class ShowcaseBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["publish", "unpublish", "delete"])
  action!: "publish" | "unpublish" | "delete";
}
