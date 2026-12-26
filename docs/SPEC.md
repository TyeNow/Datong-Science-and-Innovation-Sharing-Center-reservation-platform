# Spec - 大同科创共享中心预约平台 v1.1

> 生成日期：2026-10-27
> 基于：PRD v1.1 + architecture.md + uiux.md + openapi.yaml + SPEC-LOCK.md（含用户补丁 40915/40001）
> 状态：**用户已允许开工**（文档口径锁定）。代码未写。系统不可上线。
> 权威冲突顺序：`docs/SPEC-LOCK.md` > `docs/openapi.yaml` + `docs/uiux.md` 稳定路由 > `docs/architecture.md` > `docs/PRD.md`
> 可执行验收唯一清单：`docs/acceptance-matrix.md`（81 条）。本 Spec 不另造验收 ID。

---

## 1. 产品定义

- **一句话描述**：成都市第二十中学校（茶店子高中部）高中教育技术保障中心的实验室预约与分享平台——三类业务共用一本物理房间占用账，实验员值班台审核，学生一体机学号报名。
- **产品名**：大同科创共享中心预约平台（副标题可写「高中科创共享中心」）。
- **目标用户**：`admin`（实验员）、`teacher`、`student`（本校高中）。一体机是学生端覆盖层，不是第四角色。
- **核心问题**：纸质本 / Excel / 群接龙无法在提交瞬间拒绝房间重叠；学生申请无 2 工作日承诺；开放课报名无权威名额与 24 小时取消边界。
- **成功长什么样**：同一房间重叠时段不能双占；开放课并发不超员；实验员中位审核 ≤30s（附录 A）；学生一体机可完成报名且 15 分钟空闲后返回键不泄露上一人。
- **学校事实**：`docs/school-facts.md`。「约 13 间」为用户口径。实307 与理化生虚拟实验室是否同一物理房：待学校核验。文化词只出现在页脚与关于页。

---

## 2. MVP 范围（锁定——不在此列表的功能一律不做）

| 优先级 | 功能 | 验收摘要 | RICE |
|--------|------|----------|------|
| P0 | F-01 账号导入与安全 | AC-C-01…08 AC-K-05 | 6.7 |
| P0 | F-04 统一占用与冲突、幂等 | AC-D-07/08 AC-E-01…08 AC-G-08…10 | 6.0 |
| P0 | F-05 教师预约与审核 | AC-D-01…09 AC-K-01/03 | 5.0 |
| P0 | F-08 站内信与待办 | AC-F-05/06 AC-D-02 AC-K-05 | 5.0 |
| P0 | F-06 学生申请与 2 工作日 SLA | AC-F-01…07 AC-K-02 | 4.8 |
| P0 | F-07 开放课发布占位与报名 | AC-G-01…12 AC-K-04 | 4.5 |
| P0 | F-02 房间/节次/假期主数据 | AC-B-01…04 AC-F-03 | 4.0 |
| P0 | F-03 迁移核对与切换 | AC-B-05…08 AC-A-03 | 4.0 |
| P0 | F-12 三端 + 一体机 | AC-H-01…06 AC-K-04 | 2.8 |
| P0 | F-09 轻量成果墙 | AC-I-01…05 AC-I-10 | 2.7 |
| P0 | F-10 开展次数去重与校正 | AC-I-06…09 | 2.7 |
| P0 | F-11 Excel 导出 | AC-J-01/02 | 2.0 |
| P0 | F-13 上线保障 | AC-J-03…05 AC-K-05 | 1.6 |
| P0 | 范围负向 | AC-A-01…03：菜单无 B-* | — |

开发顺序建议（不改变范围）：F-01 → F-02 → F-04 → F-05/F-06/F-07 → F-08 → F-03 → F-09/F-10/F-11 → F-12 → F-13。F-02 未落地前禁止写占用。

---

## 3. 明确不做（Out-of-Scope — 锁定）

| 不做 | 原因 | 何时考虑 |
|------|------|----------|
| 外校共享报名（B-05） | 外校账号未建 | v1.1 |
| 校园 SSO | 无统一身份接口 | 校内身份就绪 |
| 短信 / 企业微信 | 连接器未开、需采购 | 通道开通后 |
| 微信小程序 / 鸿蒙 / 独立 App | MVP 三端 Web | 有一体机与浏览器即可 |
| 支付 | 校内免费预约 | 不做 |
| 门禁 / 刷卡 / 物联网 / 监控 | 过重 | 不做 |
| 试剂库存 / 实验考评 / 学分 | 非本中心职责 | 不做 |
| 用户自助注册 / 家长端 | 账号由管理员导入 | 不做 |
| 教师成果草稿、协办、通知草稿、完整封面工作流、学期复制课表（B-01…B-04、B-07） | Backlog | 有真实值班需求后再开 |
| 深色模式、第二套图标库、emoji 功能图标、紫粉渐变、营销 Hero | 团队 P0 | 永不作为 MVP 补丁 |

禁止路由：`/staff/*`、`/kiosk/events`、`/student/events`、`/teacher/home`。

---

## 4. 技术架构（锁定 — 含版本锚定）

点名目录（实现必须按此新建，不得另起仓库结构）：

```
apps/web/          Vite + React SPA
apps/api/          NestJS 11 + Prisma 7
apps/api/prisma/   schema.prisma + 手写 SQL 迁移（btree_gist + EXCLUDE）
docker-compose.yml web + api + postgres:18.6
docs/openapi.yaml  唯一联调契约
docs/design-tokens.json  唯一视觉 token
```

| 层 | 技术 | 实际版本 | 锁定原因 |
|----|------|----------|----------|
| 运行时 | Node.js | 24.22.x（`>=24.22.0 <25`） | LTS Krypton |
| 语言 | TypeScript | 5.8.3 | Nest 11 装饰器元数据；不升 6/7 |
| 前端 | React + react-dom | 19.3.1 | 核验日锁定 |
| 构建 | Vite | 7.3.7 | 不锁 Vite 8 |
| UI | antd | 6.6.7 | ConfigProvider token，禁止紫粉预设 |
| 路由 | react-router-dom | 7.18.4 | SPA，不用 RR8 框架模式 |
| 图标（唯一） | @ant-design/icons | 6.3.4 | Outlined 默认；仅当前导航可选 Filled；禁止 TwoTone / Lucide / emoji |
| 后端 | NestJS | 11.2.6 | 不采用 Nest 12 |
| ORM | prisma + @prisma/client | **双锁 7.10.0** | `latest` 会误装 Prisma 8 RC |
| 数据库 | PostgreSQL | 18.6 | 镜像 `postgres:18.6` |
| 扩展 | btree_gist | PG contrib | Day-0 `CREATE EXTENSION IF NOT EXISTS btree_gist`；失败走 architecture §7.2 |
| Excel | exceljs | 4.4.0 | 服务端 xlsx |
| 时间 | dayjs + Asia/Shanghai | 随 antd 6 | 落库一律 timestamptz |
| 测试 | Vitest（web）+ Jest（api） | 脚手架默认 | 后端不换 Vitest |
| 反向代理 | nginx | 1.27.x | 仅 443；80→443 |
| 容器 | Docker Compose | 3.9 | 三容器 |

认证：JWT HS256，access 8h，无 refresh。kiosk 另建 `kiosk_sessions`，请求必须带 `Authorization` + `X-Kiosk-Session`，空闲 15 分钟失效。全站 HTTPS。`Cache-Control: no-store` 用于认证与含个人数据响应。

---

## 5. API 端点清单（锁定——开发时以此 + OpenAPI 为唯一依据）

前缀 `/api/v1`。统一 `{ code, data, message }`，`code=0` 成功。分页 `{ items, total, page, limit, hasMore }`。

完整路径、请求体、错误码以 `docs/openapi.yaml` 为准。下表只锁资源面，禁止实现时另发明径。

| 资源 | Method / Path | 认证 | 要点 |
|------|----------------|------|------|
| 健康 | GET `/health` | 无 | F-13 |
| 登录 | POST `/auth/login` | 无 | 42902 |
| 改密 | POST `/auth/change-password` | JWT | 首登未改密只允许 me + 本接口 |
| 当前用户 | GET `/auth/me` | JWT | |
| kiosk | POST `/auth/kiosk/heartbeat` `/auth/kiosk/logout` | JWT + X-Kiosk-Session | |
| 用户 | GET/POST `/users` GET/PATCH/DELETE `/users/{id}` POST `/users/import` | admin | 无自助注册 |
| 实验室 | GET/POST `/labs` PATCH `/labs/{id}` | 读三角色；写 admin | 见 §6 可约判定；40915 / 40001 |
| 节次 | GET/POST `/periods` PATCH `/periods/{id}` | 写 admin | 改目录不改历史占用 timestamptz |
| 假期 | GET/POST `/holidays` PATCH/DELETE `/holidays/{id}` | 写 admin | SLA 跳过 |
| 预约 | GET/POST `/reservations` GET/DELETE `/reservations/{id}` POST `.../approve` `.../reject` | 角色拆分 | DELETE：教师仅撤回 pending；approved 取消仅 admin + 审计 |
| 申请 | GET/POST `/experiment-requests` GET `/{id}` POST approve/reject/withdraw | 角色拆分 | due_at = 2 工作日 |
| 课程 | GET/POST `/courses` GET/PATCH `/{id}` POST `.../publish` | admin 写 | 发布同事务写 occupancy |
| 报名 | GET/POST `/courses/{id}/enrollments` DELETE `.../{enrollment_id}` | student/kiosk | CAS 容量；候补 1 |
| 成果 | GET/POST `/showcases` POST `/{id}/publish` `unpublish` `reject` | 写 admin | |
| 上传 | POST `/uploads` | admin | 魔数校验，40001 |
| 通知 | GET `/notifications` `/unread-count` POST `/{id}/read` `/read-all` | JWT | |
| 迁移 | POST/GET `/migrations/batches` GET `/{id}` POST review/commit/cutover | admin | |
| 统计 | GET `/stats/activity-counts` POST `.../corrections` | admin | DISTINCT 完成事件 |
| 导出 | GET `/exports/{resource}` | admin | 42901；公式注入转义 |
| 任务 | GET `/jobs` | admin | 只读运行记录 |
| 审计 | GET `/audit-logs` | admin | append-only |
| Flag | GET `/feature-flags` | admin | kiosk/公开页 |

提交类（预约、申请、报名、**发布开放课** `POST /courses/{id}/publish`）必须 `client_token`。缺 token → 40001。同 token 不同 hash/跨接口 → **40913**。处理中 → **40914**。无 TTL。publish 请求体为 `PublishCourseRequest`。

错误码锁定：40001 / 40101 / 40301 / 40401 / 40909 / 40910 / 40911 / 40912（含 `reason=PRINCIPAL_EXISTS` 工号学号已存在，禁止与 40915 混用）/ 40913 / 40914 / **40915**（仅 `labs.room_code` 已存在）/ 42901 / 42902 / 50000。

---

## 6. 数据库表清单（锁定）

实现文件：`apps/api/prisma/schema.prisma` + `apps/api/prisma/migrations/` 手写 SQL。

| 表 | 核心字段 | 约束/索引 | 关联 |
|----|----------|-----------|------|
| users | principal UNIQUE, role, password_hash, token_ver, must_change_password, status, external_id, sso_issuer | principal unique | 1—* 业务表 |
| kiosk_sessions | user_id, device_id, last_seen_at, expires_at, revoked_at | (user_id, device_id, last_seen_at) | users |
| labs | room_code UNIQUE, name, campus, building, room_no, capacity, **open_status**, **verification_status**, verified_by, verified_at | CHECK `open_status <> 'open' OR verification_status = 'verified'`；**禁止** `status`/`active` | 1—* reservations |
| lab_aliases | lab_id, alias, source | 名称不能当唯一键 | labs |
| periods | name, sort_no, starts_local TIME, ends_local TIME | 全校共用 | |
| school_holidays | date, name, kind | | |
| reservations | lab_id, user_id, date, period_ids[], starts_at, ends_at, during tstzrange, status, **source**, source_id, group_id | EXCLUDE gist 半开 `[)`；source ∈ `teacher\|experiment_request\|open_course\|legacy_migration`（禁止 `course`）；pending\|approved 占位 | labs, users |
| experiment_requests | user_id, lab_id, title, status, due_at, sla_overdue, reservation_id | (status, due_at) | |
| courses | title, lab_id, course_date, period_ids[], starts_at, ends_at, **signup_open_at**, **signup_close_at**, reservation_id, capacity, enrolled_count, version, status | status ∈ `draft\|published\|signup_closed\|completed\|cancelled`；禁止课程态 `closed` | |
| enrollments | course_id, user_id, status | 部分唯一 enrolled\|waitlisted；全课 waitlisted 仅 1；禁止永久 (course_id,user_id) UNIQUE | |
| idempotency_keys | user_id, client_token, endpoint, request_hash, state, status_code, response_json | unique (user_id, client_token)；processing 时 status_code 可空 | |
| reconcile_leases / reconcile_runs | job_name, lease_until / status, last_error | 5 分钟 + 启动补算 | |
| showcases / media_objects | visibility, contains_minors, consent_* | | |
| notifications | user_id, event, dedupe_key UNIQUE | 逾期通知只发一次 | |
| migration_batches / migration_staging_rows | kind, status, row_no | staging 不占正式房间 | |
| audit_logs | actor_id, action, payload_json | 不软删 | |
| feature_flags | key, enabled, rollouts | | |

**可约判定（唯一）**：`open_status=open AND verification_status=verified`。  
`open_status` ∈ `open|closed|maintenance`。  
`verification_status` ∈ `pending_verification|verified`。  
新建实验室默认 `closed` + `pending_verification`。  
PATCH 改 `verified` 时服务端写 `verified_by`/`verified_at`；请求体含这两字段 → **40001**。  
未核验改 `open` → **40001**。  
`room_code` UNIQUE 映射 **40915**，禁止当 500。  
教师/学生 GET `/labs` 服务端强制可约过滤；管理员可看全部。  
写占用前再判一次可约。

占用：`during = tstzrange(starts_at, ends_at, '[)')`。相邻节次允许相接。开放课草稿不占位；publish 同事务插入 `source=open_course` 且 status=`approved`。`signup_closed` 不释放房间。

报名：单事务 `UPDATE courses SET enrolled_count = enrolled_count + 1 WHERE enrolled_count < capacity RETURNING *`；0 行走候补或 40910。取消：`now()+24h <= starts_at`。cancelled 可重报。

SLA：2 工作日，跳过周末与 `school_holidays`；`dedupe_key` 逾期通知一次。

开展次数：`COUNT(DISTINCT (source, COALESCE(source_id, id))) FILTER (WHERE status='completed')`。禁止按 reservation 行数累加。

---

## 7. 页面清单（锁定）

稳定名以 `docs/uiux.md` §11.0 为准。教师首页 **仅** `/teacher/schedule`。

| 稳定名 | 路由 | 角色 | 对应 API | Token |
|--------|------|------|----------|-------|
| login | `/login` | 全角色 | POST `/auth/login` | 浅色工作台 |
| admin-dashboard | `/admin/home` | admin | 待办计数、通知、jobs 摘要 | nav 藏青 |
| admin-reservations | `/admin/reservations` | admin | `/reservations*` | |
| admin-requests | `/admin/requests` | admin | `/experiment-requests*` | |
| admin-labs | `/admin/labs` | admin | `/labs` `/periods` `/holidays` | 冲突日历 |
| admin-courses | `/admin/courses` | admin | `/courses*` | |
| admin-showcases | `/admin/showcases` | admin | `/showcases*` `/uploads` | |
| admin-export | `/admin/export` | admin | `/exports/{resource}` | |
| admin-migration | `/admin/migration` | admin | `/migrations*` `/users/import` | |
| teacher-schedule | `/teacher/schedule` | teacher | GET `/reservations` | |
| teacher-reservation-new | `/teacher/reservations/new` | teacher | POST `/reservations` GET `/labs` | |
| student-home | `/student/home` | student | 申请/通知摘要 | |
| student-request-new | `/student/requests/new` | student | POST `/experiment-requests` | |
| student-courses | `/student/courses` | student | `/courses` enrollments | |
| student-showcases | `/student/showcases` | student | GET `/showcases` | |
| kiosk-login | `/kiosk/login` | kiosk | login + kiosk session | 热区 ≥72 |
| kiosk-courses | `/kiosk/courses` | kiosk | courses/enroll | |
| kiosk-enrollments | `/kiosk/enrollments` | kiosk | 我的报名 | |

开展次数校正：放在 `admin-dashboard` 或 `admin-showcases` 内页，不新开稳定名。  
图标映射表：`docs/uiux.md` §4，实现只许用该表组件名。  
字体：本地 `@font-face`，`runtimeCdn=forbidden`。

---

## 8. 设计 Token（锁定）

文件：`docs/design-tokens.json`（前端 import）。Phase 2 设计师须另产 `docs/design-tokens.css` 变量层。

- **主色 accent**：`#0F6E6B`（实验室青绿）
- **导航 navBg**：`#14324A`（藏青，不是紫）
- **危险 danger**：`#C2410C`（危险/不可约/失败；**不**把安全驳回写成「冲突驳回」）
- **页面底 bg**：`#F4F6F8`
- **字体**：Source Sans 3 + Noto Sans SC；等宽 IBM Plex Mono（房号/节次/学号）
- **图标库**：`@ant-design/icons@6.3.4`
- **主题**：浅色；深色本期不做
- **触摸**：PC/手机 ≥44×44；一体机主操作 ≥72×72，次操作 ≥56×56，间距 ≥16px
- **对标**：Swiss Minimalism × 教务节次网格，不是消费 App
- **组件禁止裸 hex**（`#fff`/`#000` 除外）

状态中文标签锁定见 token `statusLabel`：待审核 / 已通过 / 已驳回-时段冲突 / 已驳回-安全原因 / 已驳回-可行性 / 已取消 / 已过期 / 已完成 / 已报名 / 已候补。

---

## 9. 验收标准（锁定——QA 以此为唯一依据）

不在本 Spec 重写 81 条。引用：

- 矩阵：`docs/acceptance-matrix.md`
- 追溯：`docs/traceability.md`
- 状态只允许：文档已定义 / 待开发 / 待实测。**禁止勾已通过。**

EARS 摘要（实现必须满足，细节以矩阵为准）：

| 编号 | 功能 | EARS | 优先级 |
|------|------|------|--------|
| AC-B-01 | 房间唯一 | When 第三条相同 `room_code` 被 POST，系统必须返回 HTTP 409 且业务码 **40915** | P0 |
| AC-B-03 | 未核验不得开放 | When 对 `pending_verification` 房间 PATCH `open_status=open`，系统必须返回 **40001** | P0 |
| AC-B-02 | 可约列表 | While 理化生虚拟为 closed+pending_verification，教师可约列表必须不含该房且无 `labs.status` | P0 |
| AC-E-* | 冲突 | When 同房重叠 pending\|approved 再提交，系统必须 40909 且不写第二行 | P0 |
| AC-G-09/10 | 幂等 | When 同 token 不同内容或跨接口，系统必须 **40913** | P0 |
| AC-G 取消 | 24h | If `now()+24h <= starts_at`，系统必须允许取消；恰好 24h 允许 | P0 |
| AC-H | 一体机 | When 在教室真机操作，主热区必须 ≥72×72，运行时无外网字体 | P0 |

---

## 10. 边界与约束

- 浏览器：Chrome / Safari / Firefox 最近 2 个主版本；一体机按 1920×1080 Chrome 内核（型号 OPEN）。
- 不支持 IE。
- 时区：Asia/Shanghai；比较用 timestamptz。
- 性能：校园内网首屏 <3s；API p95 <500ms（不含导出）。压测数据量见 AC-J-04。
- 单文件上传 10MB；拒绝双扩展、路径穿越、可执行、魔数不符 → 40001。
- 单文件代码 ≤300 行；入口只装配。
- 国际化：仅简体中文。
- 文档闭合 ≠ 已实测 ≠ 可上线。总监不得代三方 RoleVerdict。

未决（`docs/decisions/OPEN-DECISIONS.md`，5 OPEN）：SSO、企微/短信、一体机型号、btree_gist 探针、外校报名。开发按当前倾向实现，不得假装已关闭。

---

## 11. 内嵌已知坑（pitfalls.jsonl）

| 坑 | 指纹 | 根因 | 修法 |
|----|------|------|------|
| Prisma 8 RC | prisma@7.10.0 | `latest` 指向 8 RC | package.json 双锁 7.10.0，脚本 `npx prisma@7.10.0` |
| btree_gist 缺失 | postgresql@18.6 | 扩展建失败则 EXCLUDE 静默不存在 | Day-0 探针；失败走 §7.2 离散节次 |
| SELECT 再 INSERT 双占 | nestjs+pg | 两请求同时过检查 | 权威靠 EXCLUDE 23P01 → 40909 |
| 先读再写容量超员 | nestjs+pg | 应用层判断 | CAS `UPDATE ... WHERE enrolled_count < capacity` |
| 闭区间误伤相邻节次 | tstzrange | `[start,end]` | 半开 `'[)'` |
| timestamp without tz | pg+dayjs | 本地/UTC 错位 | 一律 timestamptz |
| 房间三套字段 | labs | `status=active` 与 open/verification 混用 | 只允许双字段；可约须同时满足 |
| 幂等 NOT NULL 响应 | idempotency_keys | processing 无法先插 | status_code/response_json 可空 |
| enrollments 全表唯一 | (course_id,user_id) | cancelled 无法重报 | 仅部分唯一 enrolled\|waitlisted |
| 图标混库 | lucide vs antd | 设计曾写 Lucide | 只许 @ant-design/icons@6.3.4 |

---

## 12. 端到端验证步骤

本步证明「能跑核心成功流 + 一条关键错误流」，**不能**替代 81 条，也 **不能** 证明可上线。

```bash
# 0. Day-0
docker compose up -d postgres
# 在 api 容器：CREATE EXTENSION IF NOT EXISTS btree_gist; 失败则停并记 OPEN-DECISIONS
npx prisma@7.10.0 migrate deploy

# 1. 构建
cd apps/api && npm test && npm run build
cd apps/web && npm test && npm run build

# 2. 启动
docker compose up --build
# 断言 GET https://<host>/api/v1/health code=0

# 3. 核心成功流（管理员导入 → 核验房间 → 教师预约 → 审核通过）
# 3.1 POST /api/v1/auth/login 管理员
# 3.2 POST /api/v1/users/import 教师+学生各 1
# 3.3 POST /api/v1/labs { room_code:S103, name:实103, open_status:closed }
#     断言 verification_status=pending_verification
# 3.4 PATCH /labs/{id} { verification_status:verified }  断言 verified_by/at 由服务端出现
# 3.5 PATCH /labs/{id} { open_status:open }
# 3.6 教师 POST /reservations client_token=T1  断言 pending 占位
# 3.7 管理员 POST /reservations/{id}/approve  断言 approved

# 4. 关键错误流
# 4.1 另一教师同房同时段 POST  断言 HTTP 409 code=40909 且 occupancy 仍 1 行
# 4.2 POST /labs 相同 room_code  断言 code=40915
# 4.3 PATCH 未核验房 open_status=open  断言 code=40001
# 4.4 同 token 不同 body 再提交预约  断言 code=40913
```

真机、恢复演练、压测、三角色 UAT、房间物理核验未跑之前，验收矩阵保持「待实测」，不得改「已通过」。

---

## 13. 变更记录

| 日期 | 变更内容 | 原因 | 影响范围 |
|------|----------|------|----------|
| 2026-10-27 | 首版 Spec | 用户确认文档并允许开工 | 进入 Phase 2 细化，尚未写业务代码 |
| 2026-10-27 | 纳入用户补丁 40915 / 40001 | 实验室写接口缺错误码 | OpenAPI / 架构 / AC-B-01/03 / SPEC-LOCK |
| 2026-10-27 | POST `/courses/{id}/publish` 必带 `client_token`（`PublishCourseRequest`） | Phase 2 发现 OpenAPI 无 body，发布占房间必须幂等 | openapi.yaml / SPEC §5 |
| 2026-10-27 | 用户 `principal` 冲突映射 **40912** `PRINCIPAL_EXISTS` | 避免与房间 40915 混用 | openapi.yaml / phase2-api-db.md |

---

## 14. 点名实现文件（Phase 3 开工用）

**后端（apps/api）**

- `prisma/schema.prisma`、`prisma/migrations/0001_init.sql`（含 btree_gist + EXCLUDE + labs CHECK）
- `src/main.ts`、`src/app.module.ts`（只装配）
- `src/modules/auth/` `users/` `labs/` `periods/` `holidays/` `reservations/` `experiment-requests/` `courses/` `enrollments/` `showcases/` `notifications/` `audit-logs/` `exports/` `uploads/` `migrations/` `kiosk-sessions/` `reconcile/` `feature-flags/` `stats/`
- `src/common/filters/` 映射 PG 23505(room_code)→40915、23P01→40909

**前端（apps/web）**

- `src/main.tsx`、`src/app.tsx`（Router + ConfigProvider）
- `src/theme/` 只从 `docs/design-tokens.json` 映射 antd token
- `src/icons.ts` 再导出 uiux 映射表子集
- `src/pages/admin|teacher|student|kiosk/` 对应 §7 路由，禁止 `/teacher/home`
- `src/services/` OpenAPI 生成 client
- `public/fonts/` 本地 woff2

**根**

- `docker-compose.yml`、`nginx` 配置（443）
- 根与 apps 的 `package.json` 锁版本见 §4

---

## 15. 系统状态（禁止代签）

| 项 | 状态 |
|----|------|
| 文档口径 | 用户已允许开工 |
| Spec | 本文件已生成 |
| 代码 | **未开始** |
| 真机 / 恢复 / 压测 / UAT | **待执行** |
| 房间物理核验 / btree_gist 探针 | **待执行** |
| 系统可否上线 | **否** |
