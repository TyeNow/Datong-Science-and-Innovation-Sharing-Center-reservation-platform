import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Errors } from "../errors/app-error";
import { PrismaService } from "../prisma/prisma.service";
import { AuthUser } from "./auth.types";

@Injectable()
export class KioskGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: AuthUser;
      originalUrl?: string;
      path?: string;
    }>();
    const header =
      req.headers["x-kiosk-session"] || req.headers["X-Kiosk-Session"];
    const path = (req.originalUrl || req.path || "").split("?")[0];
    const kioskRoute = path.includes("/auth/kiosk/");
    if (!header && !kioskRoute) return true;
    if (!header) throw Errors.unauthorized("缺少一体机会话");
    if (!req.user) throw Errors.unauthorized();
    const session = await this.prisma.kioskSession.findFirst({
      where: { id: header, userId: req.user.id },
    });
    const now = new Date();
    const idleMs = 15 * 60 * 1000;
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      now.getTime() - session.lastSeenAt.getTime() >= idleMs
    ) {
      throw Errors.unauthorized("一体机会话已失效");
    }
    await this.prisma.kioskSession.update({
      where: { id: session.id },
      data: { lastSeenAt: now },
    });
    req.user.kioskSessionId = session.id;
    return true;
  }
}
