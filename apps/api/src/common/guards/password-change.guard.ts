import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Errors } from "../errors/app-error";
import { AuthUser } from "./auth.types";

/**
 * 首次登录必须改密期间放行的路径。
 *
 * 除了改密本身与查自己是谁，还要放行「班级选项」：
 * 教师在改密页必须先选好任教班级，而选班级需要先拿到班级清单 ——
 * 把这个接口也拦掉，页面就只能让老师凭记忆填班级名。
 * 这个接口只返回班级名与年级，不含任何学生数据。
 */
const ALLOWED = new Set([
  "/api/v1/auth/me",
  "/api/v1/auth/change-password",
  "/api/v1/classes/options",
]);

@Injectable()
export class PasswordChangeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      user?: AuthUser;
      originalUrl?: string;
      path?: string;
    }>();
    if (!req.user?.mustChangePassword) return true;
    const path = (req.originalUrl || req.path || "").split("?")[0];
    if (ALLOWED.has(path)) return true;
    throw Errors.forbidden("首次登录必须修改密码", { reason: "MUST_CHANGE_PASSWORD" });
  }
}
