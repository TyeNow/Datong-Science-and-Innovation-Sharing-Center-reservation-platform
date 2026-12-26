import { IsArray, IsIn, IsUUID } from "class-validator";

export class CourseBatchDto {
  @IsArray()
  @IsUUID("4", { each: true })
  ids!: string[];

  @IsIn(["delete"])
  action!: "delete";
}
