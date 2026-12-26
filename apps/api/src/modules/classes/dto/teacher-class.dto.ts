import { ArrayMaxSize, IsArray, IsObject, IsOptional, IsUUID } from "class-validator";

/**
 * 教师班级归属（整体替换语义）。
 *
 * class_ids 是「目标集合」而不是「增量」：管理员在「账号与权限」页看到的
 * 是一份完整名单，提交即代表全量覆盖。这样前端不需要维护差分逻辑，
 * 也不会出现「管理员以为改掉了、其实旧记录还在」的幽灵归属。
 */
export class AssignTeacherClassesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID("all", { each: true })
  class_ids!: string[];

  /** 哪些班是班主任：{ [classId]: true }。没写到的按 false 处理。 */
  @IsOptional()
  @IsObject()
  is_head_map?: Record<string, boolean>;
}
