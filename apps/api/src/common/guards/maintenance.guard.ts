import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Errors } from "../errors/app-error";
import { AuthUser } from "./auth.types";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import { SystemSettingsService } from "../../modules/system-settings/system-settings.service";

/**
 * 维护模式守卫（V2.6.4）。
 *
 * 管理员在「系统设置」里打开维护模式后：
 *   - 普通用户（teacher / student）访问任何需要登录的接口 → 503，
 *     带一句人话说明（"系统正在维护，请稍后再试"），不是干巴巴的 500；
 *   - 管理员一律放行 —— 否则打开维护模式后管理员自己也被挡在门外，
 *     就没法把它关掉了，这是最要命的一点；
 *   - 公开接口（首页概览、成果详情等）也放行 —— 维护期间至少让外面
 *     的人看到"在维护"的提示页，而不是页面直接报错。
 *
 * 放在守卫链里而不是中间件里，是因为它需要 req.user.role：
 * 中间件跑在守卫之前，那时 JWT 还没解析，拿不到角色。
 */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(
    private readonly settings: SystemSettingsService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    // 公开接口不挡：维护期间首页要能显示"系统维护中"的告示，
    // 而不是直接报连接失败
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    // 管理员永远放行，否则开了就关不掉
    if (req.user?.role === "admin") return true;

    const maintenance = await this.settings.maintenance();
    if (!maintenance.enabled) return true;

    throw Errors.serviceUnavailable(
      maintenance.message || "系统正在维护，请稍后再试。",
    );
  }
}
