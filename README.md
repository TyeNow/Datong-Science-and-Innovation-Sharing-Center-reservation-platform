# 大同科创共享中心预约平台

成都市第二十中学校（茶店子高中部）实验室预约与共享系统。角色：实验员 `admin`、教师 `teacher`、学生 `student`。教室一体机走学生端覆盖层（`/kiosk/*`），不是第四角色。

> **当前版本：V2.9.7**（NestJS 11 + Prisma 7.10 + PostgreSQL 18 + React 19 / antd 6 / Vite 7.3.7，400 接口 / 326 路径 / 95 表 / 48 迁移，含 PWA 与 Android APK/AAB 工程）。
> **在线体验站**：`https://tyenow.github.io/Datong-Science-and-Innovation-Sharing-Center-reservation-platform/`（独立静态演示，使用内置演示数据，与生产域名无关）。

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

## 验证范围说明

| 项 | 状态 |
| --- | --- |
| 单元测试（可约双字段、错误码映射、24h 取消、驳回标签） | 代码已写，依赖安装后执行 |
| tsc / eslint / vite build / nest build | 依赖安装后执行 |
| btree_gist Day-0 | 需 PostgreSQL 18.6 或 Docker；本机若无则 OPEN |
| 真机一体机 / 恢复 / 压测 / UAT / 房间核验 | 未执行，不得宣称通过 |

首次登录强制改密。不要把生产密钥写进仓库；`JWT_SECRET` 仅开发占位。
