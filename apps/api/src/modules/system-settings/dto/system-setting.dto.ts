import { IsBoolean, IsOptional, IsString, Length, MaxLength } from "class-validator";

/**
 * 系统设置的写入请求。
 *
 * 这里的字段刻意只允许「白名单里的少数几项」，
 * 而不是让前端随便往 system_settings 表里塞任意 key ——
 * 那张表将来要放维护模式、重启请求这类会影响全站可用性的开关，
 * 允许任意 key 写入等于允许前端乱设。
 */
export class UpdateSystemSettingDto {
  /** 维护模式公告文案；管理员留空则用默认文案 */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  message?: string;
}

/** 维护模式开关 */
export class SetMaintenanceModeDto {
  @IsBoolean({ message: "维护模式状态必须是布尔值" })
  enabled!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  message?: string;
}

/** 重启请求的确认体 */
export class RestartServiceDto {
  /**
   * 必须显式传 true 才执行。
   * 重启会让所有人短暂断线，没有二次确认的按钮太危险。
   */
  @IsString()
  @Length(4, 20)
  confirm!: string;
}
