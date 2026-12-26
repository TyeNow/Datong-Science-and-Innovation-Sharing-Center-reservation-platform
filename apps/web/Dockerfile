# syntax=docker/dockerfile:1
# 大同科创共享中心预约平台 — web 生产构建
# 源：apps/web（Vite 7.3.7 + React 19.3.1）
# 构建上下文为仓库根：src/theme/antd-theme.ts 通过 @docs 别名引用仓库根
# docs/design-tokens.json，别名解析为 ../../docs，故需保留 apps/web 与 docs 的相对层级。
FROM node:24.22-alpine AS build
WORKDIR /repo
COPY apps/web/package.json apps/web/package-lock.json* ./apps/web/
WORKDIR /repo/apps/web
RUN if [ -f package-lock.json ]; then npm ci --include=dev; else npm install; fi
WORKDIR /repo
COPY docs/ ./docs/
COPY apps/web/ ./apps/web/
WORKDIR /repo/apps/web
RUN npm run build

FROM nginx:1.27-alpine
# nginx 配置独立成文件，避免 heredoc 在后续编辑里被误改。
# 容器内监听 8081；宿主机只映射 127.0.0.1:8081，80/443 归 OpenResty，容器不占宿主机 80。
COPY apps/web/nginx.cloud.conf /etc/nginx/conf.d/default.conf
COPY apps/web/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8081
