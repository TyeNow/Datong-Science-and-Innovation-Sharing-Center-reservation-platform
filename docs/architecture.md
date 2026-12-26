# 成都二十中高中科创共享中心预约与分享平台 — 技术架构

文档状态：Accepted（2026-10-23）
适用范围：MVP（三端 Web：管理员 / 教师 / 学生；PC + 手机响应式；学生端一体机 1920x1080 触屏）
契约：`docs/openapi.yaml`（OpenAPI 3.0.3）为前后端唯一联调依据
决策记录：`docs/decisions/ADR-00X.md`

---

## 1. 目标与边界

### 1.1 要解决什么

校内约 13 间理化生实验室的节次制预约、学生自主实验申请（2 个工作日 SLA）、开放课程报名、成果展示、管理员审核/发布/导出。账号由管理员导入工号/学号，会话用 JWT。通知先做站内信。

### 1.2 成功长什么样

- 同一实验室同一时段不能被两笔有效预约同时占用（数据库层拒绝，而不是只靠前端提示）。
- 开放课程名额在并发报名时不会超员。
- 管理员可按角色审核、发布、导出 Excel。
- 学生一体机打开浏览器即可浏览/报名（大按钮、触控），不依赖安装 App。
- 学校内网可访问；不引入微服务、K8s、独立搜索集群。

### 1.3 本次不做（out-of-scope）

- 校园 SSO / 企业微信 / 短信通道（预留字段，MVP 不接）。
- 微信小程序、鸿蒙原生、独立教师/学生 App。
- 在线支付、设备物联网、实时视频监控。
- 全文搜索引擎（Meilisearch / Elasticsearch）。
- 微服务拆分、消息队列、K8s。
- AI 问答 / RAG。
- 紫色到粉色渐变主题、emoji 功能图标。
- 用户自助注册（仅管理员导入）。

---

## 2. 技术选型对比（至少 3 方案）

评分 1-5，权重：学习成本高、生态成熟度高、部署成本高、团队熟悉度高、扩展性低。总分按加权：学习 25%、生态 25%、部署 20%、熟悉度 20%、匹配业务（事务/RBAC/内网）10%。扩展性不计入总分。

| 维度 | 方案 A：Vite SPA + NestJS + PostgreSQL + Docker Compose | 方案 B：Next.js + FastAPI + PostgreSQL + Vercel/Railway | 方案 C：Taro/uni-app + CloudBase 云函数 + 云开发数据库 |
|------|------------------------------------------------------|------------------------------------------------------|------|
| 学习成本 | 4（前后端 TypeScript 同一语言） | 3（Python + TS 双栈） | 4（云函数范式简单，但事务弱） |
| 生态成熟度 | 5（antd 后台、Nest 模块、PG 排他约束官方文档齐全） | 5 | 3（文档文档偏小程序，复杂事务与 Excel 导出要绕） |
| 部署成本 | 4（单机 Docker；也可挂 WorkBuddy Cloud 的对象存储） | 2（海外链路；校园内网访问 Vercel 不稳定） | 4（按量，但扩展与内网策略受云开发限制） |
| 团队熟悉度 | 4（国内 B 端标准栈，见专家包 mvp-stack） | 3 | 3 |
| 业务匹配 | 5（RBAC、事务、排他约束、Excel、审计日志都是一等公民） | 4（能力够，部署形态不匹配校园） | 2（文档型库无法在 DB 层做 `[start,end)` 重叠拒绝） |
| 加权总分 | **4.35** | **3.30** | **3.35** |

结论：采用方案 A。依据专家包 `references/architecture/mvp-stack.md`「国内 B 端」基线：React + Ant Design + NestJS + TypeScript + PostgreSQL + Docker。

方案 B 否决原因：校园内网、一体机浏览器、Excel 导出与审计更适合自托管；Vercel 对校内出口不友好。
方案 C 否决原因：云开发数据库没有 PostgreSQL `EXCLUDE USING gist`，并发双占只能靠云函数里的乐观锁，无法作为权威约束；且产品是三端 Web 不是小程序。

纯静态站点：**完全不可行**。审核状态机、JWT 鉴权、预约冲突、报名名额、审计日志都需要服务端权威状态。静态托管只能作为前端构建产物的分发层，不能替代 API 与数据库。

---

## 3. 锁定技术栈（实际版本，禁止按印象升级）

版本核验日期：2026-10-23。来源：nodejs.org 发布页、npm registry、PostgreSQL 版本策略页、Prisma ORM 7 文档、PostgreSQL 18 Range Types 文档。

| 层 | 组件 | 锁定版本 | 来源与约束 |
|----|------|----------|------------|
| 运行时 | Node.js | 24.22.x（LTS Krypton） | nodejs.org：v24 为 LTS；v22 仍维护至约 2027-04；新项目用 24。`engines.node`: `>=24.22.0 <25` |
| 语言 | TypeScript | 5.8.3 | NestJS 11 装饰器仍依赖 `experimentalDecorators` + `emitDecoratorMetadata` + `reflect-metadata`。不升 TypeScript 6 / 7，避免装饰器元数据断裂 |
| 前端框架 | React + react-dom | 19.3.1 | react.dev / GitHub releases：19.3.1（2026-10-14） |
| 构建 | Vite | 7.3.7 | 7.x 仍维护（2026-10-06 发布 7.3.7）。不锁 Vite 8（Rolldown 默认，插件面未在本项目验证） |
| UI | antd | 6.6.7 | npm `antd@latest`（核验日为 6.6.7）。主题走 `ConfigProvider` token，禁止紫粉渐变预设 |
| 路由 | react-router-dom | 7.18.4 | SPA 客户端路由。新项目不引入 React Router 8 框架模式 |
| 图标（唯一） | @ant-design/icons | 6.3.4 | 全项目唯一 SVG 图标库。Outlined 默认，Filled 仅选中/强调。禁止 emoji、禁止混用 Lucide / Font Awesome |
| 后端 | @nestjs/common, core, platform-express | 11.2.6 | Nest 11.x 仍维护（2026-09-23 有 11.2.6）。不采用 Nest 12（ESM-only、Rspack、oxlint，对 MVP 学习成本过高） |
| HTTP | Express（Nest 默认适配器） | 5.x（随 @nestjs/platform-express 11 解析） | 不手写第二套 HTTP 框架 |
| 校验 | class-validator + class-transformer | 与 Nest 11 配套的当前 0.14.x / 0.5.x | DTO 与 OpenAPI 插件 `@nestjs/swagger` 对齐 |
| 认证 | @nestjs/jwt 11.x + @nestjs/passport 11.x + passport-jwt 4.0.1 | 与 Nest 11 同主版本 | JWT 放 `Authorization: Bearer` |
| 密码哈希 | bcryptjs | 3.0.x | 纯 JS，避免 Windows / 一体机部署机编译原生 bcrypt |
| ORM | prisma + @prisma/client | 7.10.0 | Prisma 8 在 2026-10 仍为 RC（`prisma@latest` 会误装 8）。必须 `prisma@7.10.0` 与 `@prisma/client@7.10.0` 双锁 |
| 数据库 | PostgreSQL | 18.6 | postgresql.org 版本策略：18 当前小版本 18.6（2026-08-13）。镜像 `postgres:18.6` |
| 扩展 | btree_gist | 随 PG 18 contrib | 排他约束需要。Day-0 必须执行 `CREATE EXTENSION IF NOT EXISTS btree_gist` |
| Excel | exceljs | 4.4.0 | 服务端生成 xlsx。不引入 SheetJS 付费构建 |
| 时间 | dayjs + 时区 `Asia/Shanghai` | 随 antd 6 使用的 dayjs | 节次换算一律先落到 timestamptz |
| 测试 | Vitest（前端）+ Jest（Nest 11 默认） | 随脚手架 | 后端不换 Vitest，避免与 Nest 11 测试工具链分叉 |
| 反向代理 | nginx | 1.27.x 稳定镜像 | 静态资源 + `/api` 反代。不引入 API 网关产品 |
| 容器 | Docker Compose | Compose spec 3.9 | 单机三容器：`web` `api` `postgres` |

前端依赖锁定（`apps/web/package.json` 不得另增图标包）：

```
react@19.3.1
react-dom@19.3.1
antd@6.6.7
@ant-design/icons@6.3.4
react-router-dom@7.18.4
vite@7.3.7
typescript@5.8.3
```

---

## 4. 分层架构

```
+--------------------------- 表现层（apps/web） ---------------------------+
|  pages/          路由页：只组装，不写 API 细节                              |
|  components/     UI 块：按功能分包，图标只从 @ant-design/icons 引入         |
|  services/       唯一 HTTP 客户端，类型从 openapi.yaml 生成                 |
|  stores/         会话、未读站内信                                            |
|  kiosk/          一体机 1920x1080：主操作热区 ≥72×72，次操作 ≥56×56；PC/手机 ≥44×44 |
+----------------------------------+--------------------------------------+
                                   | 全环境 HTTPS（含校内；HTTP 仅跳转 443）
                                   | /api/v1/*  Authorization: Bearer
+--------------------------- 表现层（apps/api controllers） ---------------+
|  参数校验（DTO） -> 调 service -> 组装 { code, data, message }             |
|  Guards: JwtAuthGuard + RolesGuard（admin|teacher|student）              |
+----------------------------------+--------------------------------------+
                                   | 禁止 controller 碰 Prisma
+--------------------------- 业务层（services） ---------------------------+
|  预约冲突编排、报名名额、SLA 工作日计算、审核状态机、审计写入               |
|  禁止 import req/res；只抛业务异常                                         |
+----------------------------------+--------------------------------------+
                                   | 禁止跨模块直连对方 repository
+--------------------------- 数据层（repositories + Prisma） --------------+
|  CRUD、事务客户端、$executeRaw（排他冲突与名额 CAS）                        |
+----------------------------------+--------------------------------------+
                                   |
+--------------------------- 基础设施 -------------------------------------+
|  PostgreSQL 18.6（btree_gist + EXCLUDE）                                  |
|  本地磁盘/WorkBuddy Storage（成果封面图，非权威业务状态）                    |
|  审计日志表（append-only）                                                 |
+--------------------------------------------------------------------------+
```

依赖只能向下。入口 `main.ts` / `main.tsx` 只装配。单文件不超过 300 行。按资源分包：每个资源 = controller + service + repository。

---

## 5. 可执行目录结构

```
apps/
  web/                         # Vite + React SPA
    src/
      main.tsx                 # 只装配 Router + ConfigProvider
      app.tsx
      pages/
        admin/
        teacher/
        student/
        kiosk/
      components/
      services/                # openapi 生成的 client
      stores/
      theme/                   # antd token，禁止紫粉渐变
      icons.ts                 # 再导出允许使用的 @ant-design/icons 子集
    index.html
  api/                         # NestJS 11
    src/
      main.ts                  # 只装配
      app.module.ts
      modules/
        auth/
        users/
        labs/
        periods/
        reservations/
        experiment-requests/
        courses/
        enrollments/
        showcases/
        notifications/
        audit-logs/
        exports/
        uploads/
        migrations/
        kiosk-sessions/
        reconcile/
        feature-flags/
      common/
        interceptors/
        filters/
        guards/
        prisma/
    prisma/
      schema.prisma
      migrations/              # 含手写 SQL：btree_gist + EXCLUDE
docker-compose.yml             # web + api + postgres:18.6
docs/
  architecture.md
  openapi.yaml
  decisions/
```

---

## 6. 认证、RBAC、账号导入与传输安全

- 账号来源：管理员 Excel/CSV 导入工号（教师/实验员）或学号（学生）。无自助注册。重复 `principal` 该行失败并汇总，整批其余行继续。
- 初始密码：导入时生成一次性口令，`must_change_password=true`。首次登录成功后必须改密，未改密只允许 `/auth/me` 与 `/auth/change-password`。密码哈希 bcryptjs，cost 10。
- 普通端会话：JWT（HS256），payload `{ sub, role, name, token_ver, sid? }`，access 8 小时。MVP 不做 refresh token。所有受保护读接口也做 owner/role 校验，学生不得读他人申请/报名/预约详情。
- 停用、管理员重置密码、用户自己改密：同一事务 `token_ver = token_ver + 1`，并撤销该用户全部 `kiosk_sessions`。旧 JWT 因 token_ver 不匹配立即 40101。
- 登录限流：键为 `principal + client_ip + user-agent 哈希`。窗口 10 分钟内同一键失败 5 次返回 42902，`Retry-After: 300`。成功登录不计入失败计数。导入/导出另走 42901（每管理员每小时 10 次）。
- 角色枚举：`admin`（实验员/管理员）、`teacher`、`student`。一个账号一个角色。
- 预留字段：`external_id`、`sso_issuer`（OPEN-DECISIONS 账号来源，不实现对接）。
- 传输：所有环境（含校内）全站 HTTPS。nginx 只对外 443；80 仅 301 到 443。禁止把 HTTP 写成可接受降级，禁止校内明文传输账号密码。校内若无公网证书，使用学校内部 CA；一体机必须预装该 CA 到系统/浏览器信任库，主机名与证书 SAN 一致。认证响应头 `Cache-Control: no-store`。
- 一体机会话：JWT 8h 不能单独作为 kiosk 凭证。登录 kiosk 时另建 `kiosk_sessions(id, user_id, device_id, last_seen_at, expires_at, revoked_at)`。后续 kiosk 请求必须带 `Authorization` 与 `X-Kiosk-Session`。每次请求校验 `revoked_at IS NULL AND now() < expires_at AND now() - last_seen_at < 15 minutes`，通过则刷新 `last_seen_at`；否则 40101。主动退出或返回键调用 `POST /auth/kiosk/logout` 写 `revoked_at`，客户端必须清 localStorage/sessionStorage 中用户数据。浏览器返回键不得显示上一学生信息。普通端不使用 kiosk_sessions。
- 心跳：`POST /auth/kiosk/heartbeat` 刷新 last_seen_at。空闲满 15 分钟后下一次任意请求失败。

---

## 7. 预约冲突（数据库层防并发双占）

规则（权威）：有效预约的占用区间为半开区间 `[starts_at, ends_at)`。两笔预约冲突当且仅当：

1. `lab_id` 相同；
2. 状态属于有效集合 `pending | approved`（拒绝、取消、过期不占位）；
3. `deleted_at IS NULL`；
4. 区间重叠：`starts_at < other.ends_at AND ends_at > other.starts_at`，等价于 `tstzrange(starts_at, ends_at, '[)') && other.during`。

相邻节次可以首尾相接：`[08:00, 08:45)` 与 `[08:45, 09:30)` 不重叠。

### 7.1 权威约束（必须落地）

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE reservations
  ADD COLUMN during tstzrange
  GENERATED ALWAYS AS (tstzrange(starts_at, ends_at, '[)')) STORED;

ALTER TABLE reservations
  ADD CONSTRAINT reservations_no_overlap
  EXCLUDE USING gist (
    lab_id WITH =,
    during WITH &&
  )
  WHERE (status IN ('pending', 'approved') AND deleted_at IS NULL);

ALTER TABLE reservations
  ADD CONSTRAINT reservations_range_valid
  CHECK (starts_at < ends_at AND NOT isempty(during));
```

依据 PostgreSQL 18 文档 8.17 Range Types / 8.17.10 Constraints on Ranges：`EXCLUDE USING GIST (room WITH =, during WITH &&)`。`btree_gist` 提供标量 `=` 的 GiST 算子类。

插入路径：

1. 应用层先按节次表把「日期 + 节次」换成 `starts_at/ends_at`（Asia/Shanghai）。
2. 单事务内 `INSERT`。若错误码 `23P01`（exclusion_violation），映射为 API `40909`「该实验室此时段已被占用」。
3. 禁止「先 SELECT 再 INSERT」作为唯一防护。SELECT 只用于给 UI 友好提示。

三类业务与迁移旧占用全部写入同一 `reservations`，不允许开放课只在 `courses.lab_id` 记房间而绕开占用：

- `source`：`teacher | experiment_request | open_course | legacy_migration`。
- `source_id`：教师预约为空（业务记录即 reservations 本身）；其余指向对应业务记录或迁移 staging 记录。
- 有效占用仍只有 `pending | approved` 且 `deleted_at IS NULL`，区间 `[start,end)`。因此教师预约、学生自主实验、开放课及旧课表的任意两两组合都受同一 EXCLUDE（或 7.2 等价约束）保护。
- 学生自主实验提交即插入 `pending` 占位，审核通过改 `approved`，拒绝/撤回/过期后释放。
- 开放课草稿不占位；发布时在同一事务创建 `approved` 占用并写回 `courses.reservation_id`，冲突则整个发布回滚并返回 40909。
- 课程完成只把占用改为 `completed`；课程取消才改为 `cancelled`。报名截止或关闭绝不释放房间。
- 历史迁移的未来有效旧占用以 `approved` 进入 reservations；已结束记录为 `completed`，不得只导入展示表。

### 7.2 若托管库不允许 `btree_gist`（降级，不是默认）

WorkBuddy Cloud Service 的 Postgres 若禁止 `CREATE EXTENSION`：**成本高但可行**，不是完全不可行。降级方案：

1. 节次是离散目录。增加 `UNIQUE (lab_id, date, period_id) WHERE status IN ('pending','approved') AND deleted_at IS NULL`。
2. 跨多节次的预约拆成多行子占用（同一 `group_id`），全部插入放在一个事务。
3. 事务隔离级别 `REPEATABLE READ`，实验室行 `SELECT ... FOR UPDATE`。

Day-0 探针：`CREATE EXTENSION IF NOT EXISTS btree_gist;` 成功则走 7.1，失败则走 7.2，并在 `docs/decisions/OPEN-DECISIONS.md` 留下运行时记录。默认实现与测试按 7.1。

---

## 8. 报名名额并发与候补 1 人

`enrolled_count` 只计 `status = enrolled` 的人数，不含候补。每课候补名额固定 1，用部分唯一索引保证，不另开计数列。

```sql
-- 正报 CAS（同一事务内先执行）
UPDATE courses
SET enrolled_count = enrolled_count + 1
WHERE id = $1
  AND deleted_at IS NULL
  AND status = 'published'
  AND enrolled_count < capacity
RETURNING *;

-- 候补上限（Day-0 迁移）
CREATE UNIQUE INDEX enrollments_one_waitlisted
  ON enrollments (course_id)
  WHERE status = 'waitlisted';

-- 同一学生同一课不可重复占位（含候补）
CREATE UNIQUE INDEX enrollments_user_active
  ON enrollments (course_id, user_id)
  WHERE status IN ('enrolled', 'waitlisted');
```

同一事务内的判定顺序（禁止先读再写）：

1. 插入 `enrollments` 前先走正报 CAS。CAS 返回 1 行：插入 `status=enrolled`。唯一约束冲突 -> `40911`。
2. CAS 返回 0 行（已满）：插入 `status=waitlisted`。若部分唯一索引冲突（候补位已被占）-> `40910`「名额已满」。
3. 课程非 `published` -> `40912`。

课程字段与开课占用：

- 一门课程只对应一次开课；系列课拆多条 courses。
- `course_date + period_ids` 为输入，`starts_at/ends_at` 为实际开课占用；`signup_open_at/signup_close_at` 仅为报名窗口，绝不用于计算房间占用或 24 小时取消边界。
- 课程还有 `reservation_id/capacity/enrolled_count/version`。报名仅在 `published` 且 `signup_open_at <= now() < signup_close_at` 时允许。
- 草稿可改房间/时间；已发布课程修改房间或时间时，必须在同一事务重新校验 EXCLUDE 并更新 reservation，冲突返回 40909。已有任一 enrolled/waitlisted 后禁止改房间/时间（40912，`reason=COURSE_HAS_ENROLLMENTS`），应取消后新建并重新通知。
- 修改请求必须携带 `version`；版本不一致返回 40912（`reason=STALE_VERSION`），成功修改后 version+1，防止管理员互相覆盖。
- 容量不得低于当前 `enrolled_count`，否则 40912。降低容量但不低于已报人数时保留现有报名，不踢人；已有候补不自动转正。提高容量也不自动转正，候补只在取消路径递补，避免编辑触发隐式通知。

取消与重报边界：

- 学生取消的允许条件统一为 `now() + interval '24 hours' <= courses.starts_at`；恰好开课前 24 小时允许，晚于该时刻返回 40912。
- `waitlisted` 取消：改 `cancelled`，不改 `enrolled_count`，候补位释放。
- `enrolled` 取消：改 `cancelled` 并 `enrolled_count-1`；若存在 `waitlisted`，同一事务转为 `enrolled` 并 `enrolled_count+1`，站内信去重通知。
- 管理员特殊取消不受 24 小时限制，但走同一事务与转正规则，必须写审计原因。
- 学生取消后，只要仍在报名窗口、课程未结束且容量/候补规则允许，可用新 client_token 重报；`cancelled` 永不阻断重报，active 部分唯一索引只挡 enrolled/waitlisted。
- 候补转正不另开公开接口。满员且候补已占用仍 40910。禁止应用内存计数。

---

## 9. 工作日 SLA 与自动状态 reconcile

学生自主实验申请：提交后 2 个工作日内管理员必须处理。工作日定义：周一至周五，排除 `school_holidays` 表（管理员维护）。计算在 service 纯函数 `addWorkdays(from, 2, holidays)`，截止时刻为第 2 个工作日 23:59:59 `Asia/Shanghai`。周五 16:00 提交则 due_at 为下周二 23:59:59；周末/节假日提交从下一个工作日起算。不引入外部日历服务。

自动状态不能只写在文档里。进程内调度（Nest `@Interval`，单实例）执行下列 job：

| job_name | 规则 | 幂等条件 |
|----------|------|----------|
| sla_scan | `experiment_requests.status=pending AND due_at < now()` 标 `sla_overdue=true` | 已 overdue 的行不再改；通知 `dedupe_key=admin:sla_overdue:{request_id}` |
| reservation_expire | `reservations.status=pending AND starts_at < now()` 改为 `expired` | 已 expired/cancelled 跳过 |
| occupancy_complete | `reservations.status=approved AND ends_at <= now()` 改为 `completed` | 已 completed 跳过 |
| course_close | `courses.status=published AND signup_close_at <= now()` 改为 `signup_closed`（不释放 reservation） | 已关闭跳过 |
| course_complete | `courses.status IN (published, signup_closed) AND ends_at <= now()` 改为 `completed`，同步 occupancy_complete | 已 completed 跳过 |

执行机制：

1. 频率：每 5 分钟。进程启动立即跑一轮 catch-up。读写路径在查询列表时若发现明显过期行可按需补算单行，但仍以 job 为准。
2. 锁：`reconcile_leases` 对 `job_name` 抢租约 4 分钟（`UPDATE ... WHERE lease_until < now() RETURNING`）。抢不到则跳过，防双跑。
3. 每次运行插入 `reconcile_runs(status=running)`，结束写 `processed_count/last_error/finished_at`。失败 `retry_count+1`，写应用日志，并向全部 admin 发站内信（dedupe_key=`admin:job_failed:{job_name}:{run_date}`，同一天同一 job 只告警一次）。
4. 所有自动迁移幂等：用状态谓词更新，`UPDATE ... WHERE status = 旧值`。重启补算不得重复改统计、不得重复发通知。
5. 开展次数：按一次活动/一次开课去重，公式为 `COUNT(DISTINCT (source, COALESCE(source_id, id))) FILTER (WHERE status='completed')`。开放课 1 门课只计 1 次（用 `source=open_course` + `source_id=course_id`）。多房间/多节次同一 `group_id` 只计 1 次。禁止对 reservation 行数累加。手工校正必须写审计：原值、新值、原因、操作人、时间。

可测场景（验收待执行，文档阶段不得写成已通过）：周五/周末/假期提交的 due_at；服务在截止时刻宕机后启动补算只发一封逾期信；pending 到点 expired 后不再占 EXCLUDE。

---

## 10. 通知

MVP：站内信表 `notifications` + 未读计数。不接短信、企业微信（OPEN-DECISIONS）。`dedupe_key` 唯一，格式 `{recipient_id}:{event}:{resource_type}:{resource_id}`。插入冲突视为已发送，吞掉第二次。逾期、候补转正、审核结果均只发一次。触发点：预约成功、申请进入待审、审核结果、SLA 逾期、课程发布、报名成功、进入候补、候补转正、报名取消、任务失败告警。预约冲突失败不发信。

---

## 11. 成果展示与文件

MVP 由管理员直接创建并发布/下架。教师草稿流属 Backlog，OpenAPI 不提供教师必经草稿接口。

可见性 `visibility`：

- `school_only`（默认，契约字段名 `school_login` 等价）：必须登录本校账号。部署层不对该路径做匿名放行。
- `campus_network_readonly`：显式开启。nginx/网关按校园网 IP allowlist 限制，互联网不可访问；不能只靠前端藏入口。
- `internet_public`：默认关闭。无未成年人素材核验不得开。

未成年人：`contains_minors` + `consent_status(unverified|verified|not_applicable)` + `consent_verified_by/at`。`contains_minors=true` 且 `consent_status!=verified` 时禁止 `internet_public`，且公开页不得输出姓名与原图。下架 `POST /showcases/{id}/unpublish` 必须写审计。

上传 `POST /uploads`：

- 声明 MIME 白名单不够。必须读文件魔数并解码校验（JPEG/PNG/WebP 头、PDF `%PDF-`），扩展名与内容不一致拒绝。
- 拒绝双扩展、路径穿越、可执行文件（exe/js/html/svg 脚本）。随机 `storage_key`，文件落在 Web 根外 `./data/uploads`，URL 不直接映射磁盘路径。
- 已发布媒体可按可见性只读；原附件默认私有，需登录且有权限的签名/鉴权下载。
- 单文件 10MB。恶意文件测试语义：改后缀的 exe、内嵌脚本的假图片、目录穿越文件名必须 40001。

---

## 12. Excel 导出与公式注入

`exceljs@4.4.0` 在 API 进程内流式 `WorkbookWriter`。导出范围：预约、申请、报名、用户名单。仅 admin。单次上限 10000 行。单元格若以 `=` `+` `-` `@` 或危险控制字符开头，导出前加前缀 `'` 并设文本格式，防止公式注入。xlsx 必须能被 Excel 打开。不在浏览器生成权威报表。

---

## 13. Feature Flag

表 `feature_flags(key, enabled, rollouts jsonb)`。MVP 用于一体机 kiosk 入口、成果公开页。实现见专家包轻量方案。无第三方 Flag 服务。

---

## 14. 搜索

数据量远低于 1 万。列表用 PostgreSQL `ILIKE` + BTree 索引（实验室名、课程名、学号）。不上独立搜索服务。

---

## 15. 数据模型（逻辑）

```
users 1---* reservations
users 1---* experiment_requests
users 1---* enrollments
users 1---* notifications
labs  1---* reservations
periods (节次目录，全校共用)
school_holidays
courses 1---* enrollments
showcases
audit_logs (append-only)
feature_flags
```

每表：`id UUID PK`、`created_at`、`updated_at`。业务删除用 `deleted_at`。`audit_logs` 不软删。

ER：

```
users (id, principal UNIQUE, role, password_hash, token_ver, must_change_password, status, last_login_at, deleted_at)
kiosk_sessions (id, user_id, device_id, last_seen_at, expires_at, revoked_at)
labs (id, room_code UNIQUE, name, campus, building, room_no, capacity, open_status, verification_status, verified_by, verified_at)
  -- open_status ∈ {open, closed, maintenance}；verification_status ∈ {pending_verification, verified}
  -- CHECK (open_status <> 'open' OR verification_status = 'verified')
  -- 可约 = open_status='open' AND verification_status='verified'；禁止 labs.status / active
  -- verified_by / verified_at 仅核验动作由服务端写入，请求体不得传
lab_aliases (id, lab_id, alias, source)
periods (id, name, sort_no, starts_local TIME, ends_local TIME)
reservations (id, lab_id, user_id, date, period_ids[], starts_at, ends_at, during, status, source, source_id, group_id)
experiment_requests (id, user_id, lab_id, title, status, due_at, sla_overdue, reservation_id)
courses (id, title, lab_id, course_date, period_ids[], starts_at, ends_at, signup_open_at, signup_close_at, reservation_id, capacity, enrolled_count, version, status)
enrollments (id, course_id, user_id, status) -- enrolled | waitlisted | cancelled
idempotency_keys (user_id, client_token, endpoint, request_hash, state, status_code, response_json, resource_type, resource_id, created_at, updated_at)
reconcile_leases (job_name, owner_id, lease_until, updated_at)
reconcile_runs (id, job_name, status, retry_count, processed_count, last_error, started_at, finished_at)
showcases (id, title, status, visibility, contains_minors, consent_status, consent_verified_by, consent_verified_at)
media_objects (id, storage_key, detected_type, size_bytes, owner_id, visibility, showcase_id)
notifications (id, user_id, event, resource_type, resource_id, dedupe_key UNIQUE, title, body, read_at)
migration_batches (id, kind, status, uploaded_by, reviewed_by, reviewed_at, committed_at, cutover_by, cutover_at)
migration_staging_rows (id, batch_id, row_no, payload_json, normalized_json, validation_status, error_codes, target_id)
audit_logs (id, actor_id, action, resource, resource_id, payload_json)
```

房间核验写入（F-02，与 OpenAPI `Lab` / `LabRequest` 对齐）：

- 无 `labs.status`、无 `active`。GET `/labs` 过滤参数仅为 `open_status`、`verification_status`。
- 教师/学生可约列表由服务端强制 `open_status=open AND verification_status=verified`，忽略试图放宽条件的查询参数。管理员列表可看全部状态。
- PATCH 将 `verification_status` 改为 `verified` 时，服务端写入当前操作者到 `verified_by`、当前时刻到 `verified_at`；请求体不得自带这两字段。
- PATCH 将 `open_status` 改为 `open` 时，若当时不是 `verified`（或缺 `verified_by`/`verified_at`），返回 40001。对应 CHECK：`open_status <> 'open' OR verification_status = 'verified'`。
- POST/PATCH `/labs` 触发 `room_code` UNIQUE（PG `23505`）时映射为 **40915**，禁止把唯一约束冲突当成 500。
- POST/PATCH `/labs` 请求体若含 `verified_by` 或 `verified_at`，返回 40001。
- 预约/申请/发布开放课写占用前必须再判一次可约，不能只信前端列表。

索引（MVP 只建高频 + 外键 + 排序；复合索引等慢查询再加，EXCLUDE 自带 GiST 除外）：

- `users(principal)` unique
- `reservations(lab_id, starts_at)`
- `reservations(user_id, created_at)`
- `experiment_requests(status, due_at)`
- `enrollments(course_id, user_id)` 禁止永久 UNIQUE。迁移必须 `DROP CONSTRAINT` 任何 `(course_id, user_id)` 全表唯一，只保留 `enrollments_user_active` 部分唯一（enrolled|waitlisted），否则 cancelled 后无法重报
- `enrollments(course_id)` 部分唯一（waitlisted，全课仅 1 条）
- `idempotency_keys(user_id, client_token)` unique
- `notifications(user_id, created_at)` where `read_at is null`
- `notifications(dedupe_key)` unique
- `kiosk_sessions(user_id, device_id, last_seen_at)`
- `migration_staging_rows(batch_id, row_no)` unique
- `audit_logs(created_at)`

---

## 16. API 约定

- 前缀：`/api/v1/`。版本在路径，不在 Header。
- 统一响应：`{ "code": 0, "data": {}, "message": "" }`。`code=0` 成功。
- 分页：`{ items, total, page, limit, hasMore }`。
- 鉴权：`Authorization: Bearer <jwt>`。登录、健康检查除外。
- 错误码（业务，HTTP 仍用 4xx/5xx）：

| code | HTTP | 含义 |
|------|------|------|
| 0 | 200/201 | 成功 |
| 40001 | 400 | 校验失败 |
| 40101 | 401 | 未登录或 JWT 无效 |
| 40301 | 403 | 角色不足 |
| 40401 | 404 | 资源不存在 |
| 40909 | 409 | 实验室时段冲突（exclusion_violation） |
| 40910 | 409 | 课程名额已满（正报满且候补位已占用） |
| 40911 | 409 | 重复报名（含已候补） |
| 40912 | 409 | 状态机不允许该流转（含开课前 24h 内自行取消、容量低于已报、版本冲突） |
| 40913 | 409 | 幂等键已用于不同 endpoint 或 request_hash |
| 40914 | 409 | 相同请求仍在处理，使用原 token 稍后重试 |
| 40915 | 409 | `labs.room_code` 已存在 |
| 42901 | 429 | 导入/导出限流 |
| 42902 | 429 | 登录限流（principal+IP/设备），响应带 Retry-After |
| 50000 | 500 | 未分类服务器错误 |

完整路径见 `docs/openapi.yaml`。变更必须先改 spec 再改代码。

### 16.1 提交幂等（client_token）

预约 `POST /reservations`、自主实验 `POST /experiment-requests`、报名 `POST /courses/{id}/enrollments` 请求体必带 `client_token`（UUID）。`request_hash = SHA-256(method + " " + path + "\n" + canonical_json(body_without_token))`。权威表：

```sql
CREATE TABLE idempotency_keys (
  user_id UUID NOT NULL REFERENCES users(id),
  client_token TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  state TEXT NOT NULL, -- processing | completed | failed
  status_code INT,
  response_json JSONB,
  resource_type TEXT,
  resource_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, client_token)
);
```

协议（禁止 status_code/response_json NOT NULL，否则无法先插入再回写）：

1. 缺少 `client_token` -> 40001。
2. `INSERT ... state='processing'`，`status_code/response_json` 可空。业务成功或确定性失败（40909/40910/40911/40912）在同一事务回写 `status_code+response_json+state='completed'` 后提交。通知与占用同事务。
3. 主键冲突：
   - 同行 `endpoint` 与 `request_hash` 均相同且 `state='completed'`：原样返回首次响应，不插第二条业务行。
   - 同行相同且 `state='processing'`：不插业务行，返回 40914（处理中，客户端用原 token 重试，等待上限 10 秒后仍 processing 则继续 40914）。
   - 同行 `endpoint` 或 `request_hash` 不同：40913「幂等键已用于不同请求」，不得跨接口重放。
4. 崩溃回滚：processing 行随事务消失，重试可安全再执行。若出现未回滚的残留 processing（进程被 kill -9 且已提交 processing 但业务未提交——禁止这种拆事务；processing 插入必须与业务同事务）。因此正常崩溃不会留下 processing。若运维手工看到残留，reconcile 将超过 15 分钟的 processing 标 `failed`，客户端再试同一 token 视为新执行前必须换 hash 或等管理员清理；默认实现不允许拆事务。
5. 前端一次点击生命周期复用 token；用户新主动提交生成新 UUID。库层不做 TTL。

---

## 17. 一体机与浏览器

- 布局：1920x1080，kiosk 路由独立。点击区：PC/手机 ≥44×44；一体机主操作 ≥72×72，次操作 ≥56×56，间距 ≥16px。避免 hover 依赖。
- 按 Chrome 内核适配；具体型号未锁定（OPEN-DECISIONS）。不依赖 WebUSB、摄像头。
- 不使用 CSS `position: sticky` 作为唯一导航；底栏固定操作区。
- 前端包必须能在内网无 CDN 离线加载：antd、@ant-design/icons、字体全部打进 bundle。禁止运行时请求 `fonts.googleapis.com` 或任何外网图标 CDN。
- 断网口径：已缓存的静态壳与只读列表可以打开。登录、提交、报名、预约、上传等写操作必须明确失败（网络错误提示），禁止本地假成功或写入后假装已占位。不承诺离线写入。
- kiosk 退出后清理本地用户数据，见第 6 节。

---

## 18. 部署、备份、性能与迁移

```
[浏览器 PC/手机/一体机]
        |
     nginx:443 (80 仅 301)
      /静态          /api/v1
   web dist         api:3000
                      |
                 postgres:5432
                 ./data/uploads（Web 根外）
```

- `docker-compose.yml` 三服务。数据卷持久化 PG 与 uploads。证书挂到 nginx：公网用正规 CA；校内可用内部 CA，一体机预装信任链。
- `campus_network_readonly` 路径由 nginx allowlist 限制源 IP，互联网不可达。
- WorkBuddy Cloud Service：可用于对象存储与（若支持 btree_gist）托管 PG。认证仍走本系统 JWT。
- 禁止 K8s、Service Mesh、独立 Redis 集群。JWT 无状态，MVP 不强制 Redis。
- 备份：每日 `pg_dump` + `./data/uploads` 打包，异地或第二磁盘保留 7 天。RPO 目标 24 小时，RTO 目标 4 小时。上线前必须在隔离环境做一次恢复演练（restore dump -> 校验表行数与抽样附件可读），记录操作人、时间、结果。文档阶段该演练为待执行，不得写成已通过。
- 性能验收待执行口径（不得写成已通过）：13 间实验室、约 2000 用户、100 并发报名、校园网 RTT < 50ms 时，预约/报名 p95 < 500ms。定时任务失败必须有日志与管理员告警。
- 课表/活动迁移（admin）：`POST /migrations/batches` 上传 staging -> 系统出重复/冲突报告 -> 人工核对（核对人、时间）-> `POST /migrations/batches/{id}/commit` 把核对后的未来占用写入 reservations -> `POST /migrations/batches/{id}/cutover` 记录切换。实 307 与理化生虚拟实验室是否同室不得擅自合并，别名进 `lab_aliases`。未经核对不得正式占用。

---

## 19. 可行性

| 功能 | 结论 | 说明 |
|------|------|------|
| 教师实验室预约 + 冲突 | 可行 | PG EXCLUDE；见第 7 节 |
| 学生自主实验 2 工作日 SLA | 可行 | 假期表 + 纯函数；无外部日历 |
| 开放课程报名 + 候补 1 人 | 可行 | 正报 CAS + `enrollments_one_waitlisted` 部分唯一索引；满员且候补占用仍 40910 |
| 成果展示审核发布 | 可行 | 状态机 + 存储 |
| 管理员导出 Excel | 可行 | exceljs 4.4.0；注意该库 2023 后发布停滞，功能够用，不升级到不存在的 5.x |
| 本地导入工号/学号 + JWT | 可行 | 无 SSO |
| 站内信 | 可行 | |
| 一体机 1920x1080 | 可行（有风险） | 型号未锁定，按 Chrome 1080p 触屏做；拿到型号后微调 |
| 企业微信通知 | MVP 不做 | 连接器关闭；成本高（采购+审批），不是技术不可行 |
| 纯静态托管整个产品 | 完全不可行 | 审核、冲突、名额、JWT 需要权威后端 |
| CloudBase 文档库做冲突权威 | 完全不可行 | 无 gist 排他约束 |
| Nest 12 / Prisma 8 | 成本高，MVP 不用 | 前者 ESM 迁移，后者仍 RC |

---

## 20. 成本（对照 development-costs.md）

对标「管理后台 8-15 页，3-5 周，2-3 人月」，本产品另加预约冲突、报名 CAS、导入导出、一体机布局。AI 辅助交付参考 4-6 周。隐性成本：一台 2C4G 即可跑 Docker（远低于 ¥100-500/月云主机上限）；无 AI API；域名与证书按校内部署可省略。图标使用 `@ant-design/icons` MIT，无额外授权。

---

## 21. 生成式代码失效防护（写入规格的已知坑）

1. 幻觉 Prisma 8 API：禁止 `db.orm.public.*`。只使用 Prisma 7 `prisma.reservation.create`。
2. 用 SELECT+INSERT 充当冲突检测：不合格。必须触发 EXCLUDE 或 CAS UPDATE。
3. 把 emoji 当图标：不合格。
4. 混用 Lucide：不合格。
5. 在 controller 里写 Prisma：不合格。
6. 单文件超过 300 行：不合格。
7. 闭区间 `[start,end]` 导致相邻节次误冲突：不合格。必须 `[)`。
8. 时区用 `timestamp without time zone` 存本地时间又按 UTC 比较：不合格。存 `timestamptz`，显示用 `Asia/Shanghai`。
9. `npx prisma` 不带 `@7`：会误装 Prisma 8 RC，破坏 migrate。脚本必须 `prisma@7.10.0`。
10. 报名用 `enrolled_count++` 在应用内存里做：不合格。
11. 候补另开第二张表或允许每课多于 1 条 waitlisted：不合格。必须部分唯一索引。
12. 提交类接口缺 `client_token` 或冲突时再插一条业务行：不合格。必须先写 `idempotency_keys`。
13. `idempotency_keys.status_code/response_json` 建成 NOT NULL：不合格。必须允许 processing 时空响应。
14. `enrollments(course_id,user_id)` 永久 UNIQUE：不合格。必须改成 active 部分唯一，否则 cancelled 无法重报。
15. 开展次数按 reservation 行数累加：不合格。必须 `DISTINCT (source, source_id/group_id)`。
16. 校内 HTTP 明文或把 kiosk 空闲只做前端跳转：不合格。

---

## 22. 端到端验证（规格收尾）

1. `docker compose up --build`，PG 日志出现 `btree_gist` 与 `reservations_no_overlap`。
2. 导入 1 名 admin、1 名 teacher、2 名 student。
3. 教师 A 预约实验室 L1 第 3 节，201。
4. 并行用 `ab` 或脚本对同一实验室同一节次打 20 个预约：恰好 1 个 201，其余 40909。
5. 发布课程容量 1；三名学生同时报名（各带独立 client_token）：恰好 1 个 enrolled、1 个 waitlisted、1 个 40910。同一学生用同一 client_token 再打报名，返回首次结果且 enrollments 仍 1 行。
5b. enrolled 学生在恰好开课前 24h 可取消：waitlisted 转 enrolled 且只收到 1 条站内信；晚于该时刻取消返回 40912。取消后在报名窗口内可用新 token 重报。
5c. 同一实验室同一时段分别创建教师预约、学生申请、开放课发布：三种 source 两两组合均由 EXCLUDE 拒绝第二笔；开放课草稿不占位，报名截止不释放。
6. 学生提交自主实验，`due_at` 为跨周末的第 2 个工作日；把系统日期拨到逾期，出现站内信与 `sla_overdue`。
7. 管理员导出预约 xlsx，exceljs 文件能被 Excel 打开。
8. 一体机视口 1920x1080 打开 `/kiosk`，主要操作按钮可点（Playwright）。
9. 构建产物无对 `fonts.googleapis.com` 或 emoji CDN 的运行时请求。

---

## 23. 图标库锁定（给前端的硬约束）

- 唯一允许：`import { XxxOutlined } from '@ant-design/icons'`（包版本 6.3.4）。
- 集中再导出：`apps/web/src/icons.ts`。页面禁止直接从其他图标包 import。
- 风格：线性 Outlined 为默认。侧栏/底栏**当前选中项**可用对应 Filled，其余状态禁止 Filled。不用 TwoTone。禁止混用第二套图标库。
- 禁止：emoji 字符、emoji 图片、Unicode 符号充图标、IconFont 在线脚本、Lucide、Heroicons、Font Awesome。

---

## 24. 给后续阶段的接口清单（摘要）

详见 `docs/openapi.yaml`。资源：`/auth/login` `/auth/me` `/auth/change-password` `/auth/kiosk/heartbeat` `/auth/kiosk/logout` `/users` `/users/import` `/labs` `/periods` `/holidays` `/reservations` `/experiment-requests` `/courses` `/courses/:id/enrollments` `/showcases` `/uploads` `/migrations/batches` `/stats/activity-counts` `/jobs` `/notifications` `/audit-logs` `/exports/:resource` `/feature-flags` `/health`。
恢复演练、真机、性能、UAT 在文档阶段列为待执行，不能把计划写成已通过。
