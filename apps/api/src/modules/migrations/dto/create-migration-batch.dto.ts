import { ArrayMaxSize, IsArray, IsIn } from "class-validator";

/** 迁移批次的三种来源，与 prisma 的 MigrationKind 枚举一一对应。 */
export const MIGRATION_KINDS = ["timetable", "activity", "occupancy"] as const;

/**
 * 新建迁移批次的请求。
 *
 * 之前用的是内联类型 `{ kind: ...; rows: never[] }`，同样没有 class-validator，
 * 空 body 时 kind 是 undefined，直接进 `prisma.migrationBatch.create()` 抛 Prisma
 * 参数校验错 → 500「服务器内部错误」。缺字段属于 400 的语义。
 *
 * rows 只做「必须是数组 + 长度上限」的结构校验：每行的字段随 kind 不同，
 * 真正的逐行字段校验在导入器里做（见 MigrationsService.create）。
 */
export class CreateMigrationBatchDto {
  @IsIn(MIGRATION_KINDS, { message: "迁移类型不正确" })
  kind!: (typeof MIGRATION_KINDS)[number];

  @IsArray({ message: "导入数据必须是数组" })
  @ArrayMaxSize(5000, { message: "单批最多导入 5000 行" })
  rows!: Record<string, unknown>[];
}
