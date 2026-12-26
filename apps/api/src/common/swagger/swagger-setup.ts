/**
 * OpenAPI 运行时文档接入（V2.9.5）
 *
 * 背景：docs/openapi.yaml 是「静态契约」，但代码改动后容易与实现漂移。
 * 这里用 @nestjs/swagger 在应用启动时扫描真实路由生成在线文档，
 * 地址 /api/v1/docs（UI）与 /api/v1/docs-json（机器可读）。
 *
 * 安全：Swagger 是静态中间件，不走全局 JwtAuthGuard；生产环境若不保护，
 * 等于把全部接口结构对公网公开。故生产强制 Basic Auth，
 * 密码由服务端 CSRF_SECRET 派生（不新增部署配置项），比较用 timingSafeEqual 防时序攻击。
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { csrfSecret } from "../config/secrets";

export const OPENAPI_META = {
  title: "成都二十中高中科创共享中心预约与分享平台 API",
  description:
    "统一响应体 {code, data, message}，code=0 成功。鉴权 Bearer JWT；一体机 kiosk 另带 X-Kiosk-Session。静态契约见 docs/openapi.yaml。",
  version: "2.9.5",
  pathPrefix: "/api/v1",
  docsPath: "api/v1/docs",
  securitySchemes: ["bearerAuth", "kioskSession"],
} as const;

export const DOCS_BASIC_USER = "api-docs";
const DOCS_PASSWORD_SALT = "kechuang-openapi-docs/v1";

/** 由服务端密钥派生文档密码：稳定、非明文、改密钥即失效。 */
export function buildDocsCredentials(secret: string): { user: string; password: string } {
  const password = createHash("sha256")
    .update(DOCS_PASSWORD_SALT)
    .update("\u0000")
    .update(secret)
    .digest("hex");
  return { user: DOCS_BASIC_USER, password };
}

/** 生产环境才启用 Basic Auth；开发/测试环境放行便于本地与 CI 查看。 */
export function docsAuthEnabled(nodeEnv: string | undefined): boolean {
  return nodeEnv === "production";
}

/** 解析并恒定时间校验 Basic Auth 头。任何异常一律当作不通过。 */
export function verifyDocsCredentials(
  header: string | undefined,
  expected: { user: string; password: string },
): boolean {
  if (!header || !header.startsWith("Basic ")) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  } catch {
    return false;
  }
  const sep = decoded.indexOf(":");
  if (sep < 0) return false;
  const user = decoded.slice(0, sep);
  const password = decoded.slice(sep + 1);
  const userBuf = Buffer.from(user);
  const passBuf = Buffer.from(password);
  const expUser = Buffer.from(expected.user);
  const expPass = Buffer.from(expected.password);
  if (userBuf.length !== expUser.length || passBuf.length !== expPass.length) return false;
  return timingSafeEqual(userBuf, expUser) && timingSafeEqual(passBuf, expPass);
}

/** 生成 Basic Auth 中间件：生产拦截，非生产直通。 */
export function docsBasicAuthMiddleware() {
  const expected = buildDocsCredentials(csrfSecret());
  const enabled = docsAuthEnabled(process.env.NODE_ENV);
  return (req: Request, res: Response, next: NextFunction) => {
    if (enabled && !verifyDocsCredentials(req.headers?.authorization, expected)) {
      res.setHeader("WWW-Authenticate", `Basic realm="${DOCS_BASIC_USER}", charset="UTF-8"`);
      res.status(401).end("Unauthorized");
      return;
    }
    next();
  };
}

/** 把 Swagger 挂到应用；文档路径带全局前缀，需显式 addServer 让"试一试"指向正确地址。 */
export function setupOpenApi(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle(OPENAPI_META.title)
    .setDescription(OPENAPI_META.description)
    .setVersion(OPENAPI_META.version)
    .addBearerAuth({ type: "http", scheme: "bearer", bearerFormat: "JWT" }, "bearerAuth")
    .addApiKey(
      { type: "apiKey", name: "X-Kiosk-Session", in: "header" },
      "kioskSession",
    )
    .addServer(OPENAPI_META.pathPrefix)
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    deepScanRoutes: true,
  });
  SwaggerModule.setup(OPENAPI_META.docsPath, app, document, {
    swaggerOptions: { persistAuthorization: true },
    // 全局前缀已由 addServer 声明，Swagger UI 的 json 端点走 setup 自己注册的路径
    jsonDocumentUrl: `${OPENAPI_META.docsPath}/openapi.json`,
  });
}
