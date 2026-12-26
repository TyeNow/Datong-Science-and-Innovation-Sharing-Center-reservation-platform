import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { Errors } from "../errors/app-error";
import { PrismaService } from "../prisma/prisma.service";
import { AuthUser } from "./auth.types";
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY } from "../decorators/public.decorator";

type JwtPayload = {
  sub: string;
  role: AuthUser["role"];
  name: string;
  token_ver: number;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: AuthUser;
    }>();
    // 可选登录：带合法 token 就解析身份，没有 / 无效就按匿名放行（req.user 不设）。
    // 这里必须放在「无 header 抛 401」之前，否则匿名访客看公开详情会被挡。
    const optional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const header = req.headers.authorization || req.headers.Authorization;
    if (optional) {
      if (!header || !header.startsWith("Bearer ")) return true;
      try {
        const payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
        const user = await this.prisma.user.findFirst({
          where: { id: payload.sub, deletedAt: null },
        });
        if (
          user &&
          user.status === "active" &&
          user.approvalStatus === "approved" &&
          user.tokenVer === payload.token_ver
        ) {
          req.user = {
            id: user.id,
            role: user.role,
            name: user.name,
            tokenVer: user.tokenVer,
            mustChangePassword: user.mustChangePassword,
          };
        }
      } catch {
        // token 过期 / 伪造：按匿名处理，公开详情仍可看。
      }
      return true;
    }
    if (!header || !header.startsWith("Bearer ")) throw Errors.unauthorized();
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
    } catch {
      throw Errors.unauthorized();
    }
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
    });
    if (
      !user ||
      user.status !== "active" ||
      user.approvalStatus !== "approved" ||
      user.tokenVer !== payload.token_ver
    ) {
      throw Errors.unauthorized();
    }
    req.user = {
      id: user.id,
      role: user.role,
      name: user.name,
      tokenVer: user.tokenVer,
      mustChangePassword: user.mustChangePassword,
    };
    return true;
  }
}
