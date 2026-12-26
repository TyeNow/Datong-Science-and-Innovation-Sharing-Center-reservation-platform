import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Errors } from "../errors/app-error";
import { AuthUser } from "./auth.types";

const ALLOWED = new Set(["/api/v1/auth/me", "/api/v1/auth/change-password"]);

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
