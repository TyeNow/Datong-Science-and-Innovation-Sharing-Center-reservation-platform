import { IsBoolean, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from "class-validator";

/**
 * 功能开关的写入请求。
 *
 * 之前这里用的是内联类型 `{ key: string; enabled: boolean; rollouts?: unknown }`，
 * 没有 class-validator 装饰器，于是全局 ValidationPipe 认不出这是个待校验对象，
 * 一个字段都不校验：`PUT /feature-flags` 带空 body 时 key 是 undefined，
 * 直接进了 `prisma.featureFlag.upsert({ where: { key: undefined } })`，
 * Prisma 抛参数校验错，全局过滤器兜成 500「服务器内部错误」。
 *
 * 那是调用方漏传字段（400 的语义），不是服务器故障。
 */
export class UpsertFeatureFlagDto {
  /** 开关标识，全局唯一 */
  @IsString()
  @IsNotEmpty({ message: "开关标识不能为空" })
  @MaxLength(64)
  key!: string;

  @IsBoolean({ message: "启用状态必须是布尔值" })
  enabled!: boolean;

  /** 灰度配置：{ user_ids?: string[]; percentage?: number } */
  @IsOptional()
  @IsObject({ message: "灰度配置必须是对象" })
  rollouts?: Record<string, unknown>;
}
