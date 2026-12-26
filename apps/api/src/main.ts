import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { corsOrigins } from "./common/config/env";
import { assertProductionSecrets } from "./common/config/secrets";
import { Errors } from "./common/errors/app-error";
import { docsBasicAuthMiddleware, setupOpenApi } from "./common/swagger/swagger-setup";

async function bootstrap() {
  // 生产密钥强校验放在最前面：密钥不合格就不该有任何请求被处理。
  const isProd = assertProductionSecrets();

  const app = await NestFactory.create(AppModule, { cors: false });
  // 默认 express.json() 上限只有 100KB：批量导入 / 富文本带图时 150KB~1MB 的请求
  // 会被 body-parser 直接拒掉。这里提前注册 2MB 上限（先注册的解析器先消费，
  // 后续 Nest 默认解析器看到 req._body 会跳过），并在过滤器里兜底 413。
  const bodyParserApp = app as unknown as {
    useBodyParser: (type: string, opts: Record<string, unknown>) => void;
  };
  bodyParserApp.useBodyParser("json", { limit: "2mb" });
  bodyParserApp.useBodyParser("urlencoded", { extended: true, limit: "2mb" });
  app.setGlobalPrefix("api/v1");
  app.enableCors({
    origin: corsOrigins(),
    methods: ["GET", "POST", "PATCH", "DELETE", "PUT", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Kiosk-Session",
      // CSRF 双提交令牌：写操作必须带
      "X-CSRF-Token",
      // V2.4 全局幂等键（#127-4）
      "Idempotency-Key",
    ],
    credentials: true,
    maxAge: 86400,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      // V2.2（I 组）：全局不再因「多传了字段」直接 400。
      // whitelist: true 仍会把未声明字段从 DTO 里剥离，不会写进库；
      // 关掉 forbidNonWhitelisted 只是把「参数校验失败」换成「静默忽略多余字段」，
      // 避免表单里残留的旧字段（比如身份切换后留下的空串）把整个请求打回。
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors) => {
        const fields = errors.map((e) => e.property);
        return Errors.validation("参数校验失败", { fields });
      },
    }),
  );
  // OpenAPI 在线文档：生产环境 Basic Auth 保护，路径 /api/v1/docs。
  // 中间件必须在 setup 之前注册，否则静态资源绕过鉴权。
  const httpAdapter = app.getHttpAdapter();
  // 关闭 Express 默认的 X-Powered-By 响应头，减少服务端技术栈指纹暴露。
  (httpAdapter.getInstance() as { disable?: (name: string) => void }).disable?.("x-powered-by");
  httpAdapter.use("/api/v1/docs", docsBasicAuthMiddleware());
  setupOpenApi(app);

  const port = Number(process.env.PORT || 3000);
  await app.listen(port);
  // 启动日志不打印密钥，只标记模式，便于排查"是不是忘了配密钥"。
  console.log(`[kechuang-api] 已启动 · ${isProd ? "生产模式（密钥已校验）" : "开发模式"} · 端口 ${port}`);
}

void bootstrap();
