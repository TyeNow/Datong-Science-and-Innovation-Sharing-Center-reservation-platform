# 大同科创共享中心预约平台 — api 生产镜像
#
# 两处关键点，改动前请先读：
# 1) Prisma 7 把 client 生成到 src/generated/prisma（.js + .d.ts），tsc 不会把 .js 搬进 dist，
#    所以必须手工 cp 到 dist/generated/prisma。缺这一步时镜像能构建成功，但容器一启动就
#    报 Cannot find module '../../generated/prisma'——属于"构建绿、运行红"的隐蔽故障。
# 2) 用多阶段构建剥离 devDependencies（typescript / jest / eslint 共 1.1GB），
#    服务器只有 2GB 内存，镜像 1.66GB 传上去既慢又挤占磁盘。
# 3) 构建上下文是仓库根目录，Prisma schema 与 nest 配置都在 apps/api；
#    npm 依赖仍在根目录安装（workspace），生成与编译必须切到 apps/api 执行。
# 4) 直接调用 /app/node_modules/.bin 下的本地 CLI。npx prisma@7.10.0 会另装一份，
#    加载 prisma.config.ts 时找不到 workspace 里的 dotenv，构建会失败。

FROM node:24.22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
# npm install 需要看到 workspace 清单才会安装 apps/api 的 prisma/nest CLI；
# 若等到 COPY . . 之后才装，/app/node_modules/.bin 里没有这两个命令。
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm install
COPY . .
WORKDIR /app/apps/api
# prisma.config.ts 用 env("DATABASE_URL")，generate 阶段虽不连库但仍要求变量存在。
# 构建期给一个占位值（不写进镜像环境）；运行时的真实值由 compose 的 .env.cloud 提供。
RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" /app/node_modules/.bin/prisma generate \
 && /app/node_modules/.bin/nest build \
 && mkdir -p dist/generated \
 && cp -r src/generated/prisma dist/generated/prisma

FROM node:24.22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
# 与 build 阶段同理：没有 workspace 清单时 npm 不会装 apps/api 的运行时依赖，
# 容器启动会直接报 Cannot find module '@nestjs/core'。
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
# prisma CLI 只用于启动时 migrate deploy，不进 prod 依赖，单独装且不写回 package.json
RUN npm install --omit=dev \
 && npm install --no-save prisma@7.10.0 \
 && npm cache clean --force
COPY --from=build /app/apps/api/dist ./dist
COPY --from=build /app/apps/api/prisma ./prisma
# schema.prisma 里没有写 url，DATABASE_URL 由 prisma.config.ts 的 datasource 提供，
# 少了这个文件 migrate deploy 会直接报「datasource url 缺失」
COPY --from=build /app/apps/api/prisma.config.ts ./prisma.config.ts
EXPOSE 3000
CMD ["sh", "-c", "/app/node_modules/.bin/prisma migrate deploy && node dist/main.js"]
