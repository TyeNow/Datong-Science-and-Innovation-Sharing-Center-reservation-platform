# 大同科创共享中心预约平台

成都市第二十中学校（茶店子高中部）实验室预约与共享系统。角色：实验员 `admin`、教师 `teacher`、学生 `student`。教室一体机走学生端覆盖层（`/kiosk/*`），不是第四角色。

> **当前版本：V2.9.10**（NestJS 11 + Prisma 7.10 + PostgreSQL 18 + React 19 / antd 6 / Vite 7.3.7，含 PWA、Android APK/AAB 工程与 GitHub Pages 独立体验站）。
> **在线体验站（GitHub Pages）**：`https://tyenow.github.io/Datong-Science-and-Innovation-Sharing-Center-reservation-platform/`
> 体验站由真实前端源码构建，所有接口请求在浏览器内由 `demo-api.js` 模拟应答，**不连接生产数据库、不使用 dt.ty2c.com**；**已删除全部真实活动照片/实拍图与原有真实成果**，实验室与成果封面统一替换为原创 SVG 矢量插画。

## 体验站账号与密码

登录页直接展示以下 3 张演示账号卡，**点击卡片可一键登录**，也可手动输入账号与密码。登录后点击左下角「DEMO · 切换账号」可随时切换角色。

| 角色 | 登录账号 | 密码 | 体验范围 |
| --- | --- | --- | --- |
| 管理员 / 实验员 | `demo_admin` | `Demo@2026` | 实验室与课程管理、用户管理、申请审核、成果管理等后台 |
| 指导教师 | `demo_teacher` | `Demo@2026` | 实验室预约、新建课程、代学生申请、班级成果查看 |
| 学生 | `demo_student` | `Demo@2026` | 开放课报名、实验申请、我的成果、成长工作台 |

说明：
- 账号密码由前端 `demo-api.js` 严格校验，输错密码会提示账号或密码不正确。
- 演示数据只保存在当前浏览器内存中，不持久化；刷新页面恢复初始状态。
- **原有成果与真实图片已删除**：原先 6 条预置成果与 35 张真实活动照片已从体验站移除；替换为 4 条明确标注「演示」的纯虚构图文成果（配原创矢量插画封面与正文插图）和 11 幅实验室矢量插画，访客新建数据仅临时存在于浏览器内存。
- **工作台演示数据增强**：内置了演示课题、动态、通知、班级画像与预约申请数据，登录后各工作台页面展示更完整直观。
- 本仓库源码与当前 `gh-pages` 体验站同步：`scripts/build-demo-site.mjs` 可从 `apps/web/dist` 一键重新生成体验站。

## V2.9.8–2.9.10 更新摘要

- **成果可见范围收紧**：学生仅看本人、教师看本班学生成果、管理员全量；匿名仅看「已发布 + 互联网公开 + 公开申请已批准 + 授权已核验」的成果，越权访问统一返回 404。
- **进阶视图与班级画像**：成长工作台支持基础 / 进阶视图，班级画像可在进阶视图「支撑线」页签直接渲染（教职工角色隔离）。
- **请求体容错**：JSON 解析上限提升至 2MB，`PayloadTooLargeError` 等 body-parser 错误由全局过滤器正确映射为 413（`41301`）/ 400，不再误报 500。
- **依赖安全加固**：在根 `package.json` 用 `overrides` 统一锁定 `multer ^2.5.0`、`lodash ^4.18.1`、`deepmerge-ts ^8.0.0`、`uuid ^11.1.1`，消除嵌套旧版本漏洞。
- **运维与安全响应头**：容器启用健康检查与日志轮转，静态页补齐 `X-Content-Type-Options` 等安全头并关闭 `X-Powered-By`。

## V2.9.5–2.9.7 主要功能

- **预约候补 / 排队**：独立表 `reservation_waitlists`，状态仅 `waiting / promoted / cancelled`，冲突（40909）后可加入，时段释放后按 FIFO 递补；**不含签到 / 核销 / 到场核验**。
- **智能时段推荐**：以全部启用节次为基准 LEFT JOIN 历史预约，冷门节次优先，前端「荐」角标可见。
- **成长档案导出**：ExcelJS 多 sheet 导出，`sanitizeCell` 防公式注入。
- **全局搜索**：后端多表 UNION ALL 检索（角色隔离、敏感字段不投影）+ 前端功能入口索引，结果均可点击直达。
- **OpenAPI 接口文档**：`/api/v1/docs` 与 `/api/v1/docs/openapi.json`，生产环境 Basic Auth 保护（密码由 `CSRF_SECRET` 派生）。

## 安全说明

本仓库**不含**任何生产密钥、服务器私钥、签名 keystore（`.jks`）、数据库备份或 `.env.cloud.production`。`.gitignore` 已排除 `.env`、`*.pem`、`*.key`、`*.jks` 等敏感文件；`apps/api/.env` 与 `src/common/config/secrets.ts` 中仅保留开发占位值。部署时请通过环境变量注入真实的 `DATABASE_URL`、`JWT_SECRET`、`CSRF_SECRET`、`SMTP_PASSWORD`。

以下为 MVP 阶段的原始契约与本机验证说明，保留作为架构基线；文档口径已闭合不等于已上线。btree_gist 探针、真机、恢复、压测、UAT、房间物理核验均未在本机实测，**不可按生产系统启用**。

## 锁定版本

| 组件 | 版本 |
| --- | --- |
| Node | `>=24.22.0 <25`（Docker 镜像 `node:24.22-*`） |
| NestJS | 11.2.6（`@nestjs/jwt` 11.0.2，`@nestjs/passport` 11.0.5） |
| Prisma | **双锁 7.10.0**，禁止 latest / 8 RC |
| PostgreSQL | 18.6 |
| React / Vite / antd | 19.3.1 / 7.3.7 / 6.6.7 |
| `@ant-design/icons` | 6.3.4（Outlined 默认；当前导航可用 Filled；禁止 TwoTone / Lucide / emoji） |

本机若只有 Node 22，可用 `--engine-strict=false` 做开发验证，交付运行环境仍按 Node 24。

## 目录

```
apps/api    NestJS API + Prisma + 手写 0001_init.sql
apps/web    Vite SPA（admin / teacher / student / kiosk）
docs        PRD / SPEC / OpenAPI / 验收矩阵
docker-compose.yml
```

权威契约：`docs/SPEC.md`、`docs/SPEC-LOCK.md`、`docs/openapi.yaml`。

## 关键口径（实现必须遵守）

- 房间可约 = `open_status=open` **且** `verification_status=verified`。请求体不得带 `verified_by` / `verified_at`。
- 占用单表 `reservations`，半开区间 `[start,end)`；`pending|approved` 占位；`source` ∈ `teacher | experiment_request | open_course | legacy_migration`（禁止 `course`）。
- 错误码：房间编码冲突 **40915**；工号冲突 **40912 PRINCIPAL_EXISTS**；未核验改 open **40001**；占用冲突 **40909**。
- `POST /courses/{id}/publish` 必须带 `client_token`。
- 路由禁止 `/teacher/home`、`/staff/*`、`/kiosk/events`。教师首页是 `/teacher/schedule`。
- 幂等 `client_token` 永久有效，无 TTL。
- 81 条验收不得勾「已通过」。文档闭合 ≠ 已实测 ≠ 可上线。

## 本机开发（无 Docker）

需要本机 PostgreSQL 18.6（或兼容版本且能 `CREATE EXTENSION btree_gist`）。

```bash
# API
cd apps/api
npm install --workspaces=false --engine-strict=false --ignore-scripts
npx prisma@7.10.0 generate
npx prisma@7.10.0 migrate deploy
npm run test:unit
npm run type-check
npm run build

# Web
cd apps/web
npm install --workspaces=false --engine-strict=false --legacy-peer-deps
npm test
npm run typecheck
npm run build
```

Day-0 探针必须先于业务：

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
```

失败则按 `docs/architecture.md` §7.2 走 `period_unique` 回退，不得静默跳过。可用 `scripts/probe-btree-gist.sh`。本机无 Docker 时脚本记 `RESULT=NOT_RUN`，探针保持 OPEN。

## Docker Compose（有 Docker 时）

```bash
docker compose up --build
```

- postgres:18.6 `5432`
- api `3000`（`/api/v1`）
- web `80`（`/api/` 反代到 api）

web Dockerfile 使用 `npm ci`，需要先在 Node 24 下生成 `package-lock.json`。

## 更新 GitHub Pages 独立体验站

前端代码修改后，按以下步骤同步 `gh-pages` 体验站：

```bash
node scripts/build-demo-site.mjs   # 自动以 /<仓库名>/ 为 base 构建 apps/web/.demo-dist 并生成 .demo-site/（含 .nojekyll）
# 将 .demo-site/ 内全部内容提交到 gh-pages 分支根目录
```

构建器会自动：注入子路径 `<base>` 与 `BrowserRouter` basename 适配、关闭 Service Worker 缓存、写入 3 个演示账号、清空预置成果。

## 验证范围说明

| 项 | 状态 |
| --- | --- |
| 单元测试（可约双字段、错误码映射、24h 取消、驳回标签） | 代码已写，依赖安装后执行 |
| tsc / eslint / vite build / nest build | 依赖安装后执行 |
| btree_gist Day-0 | 需 PostgreSQL 18.6 或 Docker；本机若无则 OPEN |
| 真机一体机 / 恢复 / 压测 / UAT / 房间核验 | 未执行，不得宣称通过 |

首次登录强制改密。不要把生产密钥写进仓库；`JWT_SECRET` 仅开发占位。
