import { Body, Controller, Get, Post } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { RestartServiceDto, SetMaintenanceModeDto } from "./dto/system-setting.dto";
import { SystemSettingsService } from "./system-settings.service";

/**
 * 管理员「系统设置」接口。
 *
 * 整类 @Roles("admin")：维护模式与重启都是影响全站可用性的操作，
 * 任何非管理员账号都不该碰到。
 */
@Controller("system-settings")
@Roles("admin")
export class SystemSettingsController {
  constructor(private readonly service: SystemSettingsService) {}

  /** 系统设置总览：维护模式、重启请求、运行状态 */
  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.service.overview(user);
  }

  /** 切换维护模式 */
  @Post("maintenance")
  setMaintenance(@CurrentUser() user: AuthUser, @Body() dto: SetMaintenanceModeDto) {
    return this.service.setMaintenance(user, dto.enabled, dto.message);
  }

  /**
   * 请求重启服务。
   *
   * 这里只登记请求，真正执行由宿主上的守护脚本轮询 system_settings 完成
   * （容器内没有 docker 客户端，也不该挂 docker.socket）。
   */
  @Post("restart")
  restart(@CurrentUser() user: AuthUser, @Body() dto: RestartServiceDto) {
    if (dto.confirm !== "restart") {
      // 确认串不对就是调用方没走二次确认，直接 400，
      // 不能返回 200 + ok:false —— 那会让前端误以为请求已受理
      throw Errors.validation("请确认重启操作");
    }
    return this.service.requestRestart(user);
  }
}
