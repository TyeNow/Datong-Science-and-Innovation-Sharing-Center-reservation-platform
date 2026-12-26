# 线上功能走查缺陷清单

- 走查对象：https://dt.ty2c.com（容器 kechuang-api / kechuang-web）
- 走查时间：2026-11-21 17:00 ~ 17:20 (Asia/Shanghai)
- 方法：API 直探（curl）+ 源码对照（apps/api/src、apps/web/src），未重启、未改代码、未部署
- 结论：发现 **6 个真实缺陷**（1 严重 / 3 一般 / 2 轻微），另记录 3 个「不构成缺陷但需知晓」的观察点

---

## 一、缺陷清单（按严重级别排序）

### 【严重】D-1 预约/课程的开始时间整体偏移 8 小时，上课时间显示错误

**涉及页面或接口**
- `POST /api/v1/reservations`、`POST /api/v1/experiment-requests`、`POST /api/v1/courses`（全部走 `resolveRange`）
- 读取端：`GET /api/v1/reservations`、`GET /api/v1/experiment-requests`、`GET /api/v1/courses`、`GET /api/v1/public/overview`
- 页面：公开首页课程卡（`PublicHomePage.tsx:535`）、公开实验室页「今天在这里」（`PublicLabPage.tsx:77`）、管理员预约表、成长工作台数字孪生（`LabTwinPanel.tsx:63`）

**复现步骤**
1. `GET /api/v1/periods` → 第3节 `starts_local = "10:00"`（这是「本地墙上时钟」的 10:00）
2. 教师 `POST /api/v1/reservations`，`date=2026-11-27`，`period_ids=[第3节]`
3. 观察返回：`starts_at = "2026-11-27T10:00:00.000Z"`
4. 换算：`2026-11-27T10:00:00Z` 在 Asia/Shanghai = **2026-11-27 18:00**
5. 浏览器端 `formatDateTime()`（`apps/web/src/lib/format.ts:8`，用 `new Date(v).getHours()`）渲染成 **18:00**，而节次目录写的是第3节 10:00

**实际结果 vs 预期结果**
- 实际：第3节（10:00 上课）的预约 `starts_at` 换算成本地时间是 18:00；管理员/学生看到的是 18:00
- 预期：`starts_at` 应为 `2026-11-27T02:00:00.000Z`（= 本地 10:00），与 `periods.starts_local` 一致
- 额外影响（已在容器内实测）：
  - **晚间节次跨日错乱**：`starts_local = 20:00` 的节次，存成 `2026-11-24T20:00:00Z`，日期直接跑到前一天（偏移 −16 小时）
  - **占用冲突判定失真**：`reservations.during` 是 `tstzrange` 排他约束（`schema.prisma:338`）。同一 lab 同一墙上时钟的两个预约，因为 `starts_at/ends_at` 整体平移，**彼此仍然对齐**，所以排他约束本身不误判；但 `reservation_expire` 定时任务（`reconcile.service.ts:165`，判 `startsAt < new Date()`）会把「其实还没开始」的预约提前/推迟 8 小时标记为 expired —— 上午 10:00 的课，实际到 18:00 才被判过期
  - **报名 24 小时取消边界失真**：`enrollments.service.ts:161` 用 `course.startsAt - 24h` 与 `new Date()` 比，边界同样偏移 8 小时
  - **`occupancy_complete`**（`reconcile.service.ts:171`，判 `endsAt <= new Date()`）同样偏移
  - **公开首页课程卡**（`PublicHomePage.tsx:535`）和**公开实验室页**（`PublicLabPage.tsx:77`）两处渲染方式还不一致：前者用 `formatDateTime`（→18:00），后者用 `v.slice(11,16)`（→10:00），同一份数据两个页面显示不同时间

**根因定位**
`apps/api/src/common/utils/period-range.ts:18-24`
```ts
function timePart(value: Date | string): string {
  if (typeof value === "string") { ... }
  return dayjs(value).format("HH:mm:ss");   // ← 第 23 行
}
```
`periods.starts_local` 在库中是 `@db.Time(0)`（`schema.prisma:305`），Prisma 读出来是**以 UTC 锚定的 Date**（`1970-01-01T08:00:00.000Z` 表示「08:00」）。第 23 行用 `dayjs(value).format()`，dayjs 默认按**进程本地时区**（容器 `TZ=Asia/Shanghai`）格式化，于是拿到的是 `16:00`，比真实值多 8 小时。
随后第 41 行 `dayjs.tz(\`${date} ${start}\`, TZ)` 又把「16:00」当上海本地时间解析 —— 两次转换互相抵消，最终 `starts_at` 恰好等于「把墙上时钟当成 UTC」的错值。

容器内实测对比（`docker exec kechuang-api node -e ...`）：
```
TZ=UTC         timePart(08:00Z) = 08:00:00 → 2026-11-28T00:00:00.000Z   ✅ 正确
TZ=Asia/Shanghai timePart(08:00Z) = 16:00:00 → 2026-11-28T08:00:00.000Z ❌ 偏 8 小时
```
所以这个 bug 只在 `TZ=Asia/Shanghai` 的生产容器上出现，本地开发（TZ=UTC）测不出来 —— 这正是它能上线的原因。`.env.cloud` / `docker-compose.cloud.yml` 里 `TZ: Asia/Shanghai` 是有意为之。

**建议修法**
`period-range.ts:18-24` 的 Date 分支改为按 UTC 取时分（`@db.Time` 本身就是 UTC 锚定的时分）：
```ts
function timePart(value: Date | string): string {
  if (typeof value === "string") {
    if (/^\d{2}:\d{2}/.test(value)) return value.slice(0, 8);
    return dayjs(value).format("HH:mm:ss");
  }
  return value.toISOString().slice(11, 19);   // ← 改为 UTC 取时分
}
```
容器内实测修法结果：
```
08:00:00 → 2026-11-25T00:00:00.000Z  ✅
10:00:00 → 2026-11-25T02:00:00.000Z  ✅
20:00:00 → 2026-11-25T12:00:00.000Z  ✅（不再跨日）
```
同时建议：
1. 修完后需**回填存量数据**：`UPDATE reservations SET starts_at = starts_at - interval '8 hours'` 等（新数据不受影响，但已排的课表要改）
2. `PublicLabPage.tsx:77` 的 `v.slice(11,16)` 改为与其它页面一致的 `formatDateTime`，否则修完两个页面会反着错
3. 补一条单元测试锁定「TZ=Asia/Shanghai 时第3节 = 10:00」

---

### 【一般】D-2 `GET /api/v1/users?role=bogus`（或 `status=bogus`）返回 500

**涉及页面或接口**：`GET /api/v1/users`（管理员账号设置页 `AdminUsersPage.tsx:39`）

**复现步骤**
```
curl -H "Authorization: Bearer <admin>" "https://dt.ty2c.com/api/v1/users?role=bogus"
```

**实际结果 vs 预期结果**
- 实际：`HTTP 500` `{"code":50000,"data":{},"message":"服务器内部错误"}`
- 预期：`HTTP 400` + 明确文案（如同接口族的 `GET /reservations?status=bogus` → 400「未知的状态筛选：bogus」）

**根因定位**
`apps/api/src/modules/users/users.repository.ts:18-19`
```ts
...(params.role ? { role: params.role as Prisma.EnumUserRoleFilter["equals"] } : {}),
...(params.status ? { status: params.status as never } : {}),
```
`as never` 是纯 TS 类型断言，运行时不做任何校验，非法值直接进 Prisma → `PrismaClientValidationError: Invalid value for argument 'role'. Expected UserRole.` → 被 `http-exception.filter.ts` 当成未捕获异常 → 500。容器日志已确认：
```
ERROR [HttpExceptionFilter] unhandled: PrismaClientValidationError:
Invalid `prisma.user.findMany()` invocation:
Invalid value for argument `status`. Expected UserStatus.
```
对比：`reservations.service.ts:198` 已经用 `pickEnum()`（`common/utils/validate.ts:26`）做了收敛并返回 400，用户模块漏了。

**建议修法**
`users.service.ts:86` 的 `list()` 里加枚举收敛：
```ts
role: pickEnum(query.role, ["student","teacher","admin"] as const, "角色"),
status: pickEnum(query.status, ["active","disabled"] as const, "账号状态"),
```
（`pickEnum` 已在 `common/utils/validate.ts` 里现成，直接复用。）

---

### 【一般】D-3 `GET /api/v1/labs?open_status=bogus`（或 `verification_status=bogus`）返回 500

**涉及页面或接口**：`GET /api/v1/labs`（实验室管理页 `AdminLabsPage.tsx`）

**复现步骤**
```
curl -H "Authorization: Bearer <admin>" "https://dt.ty2c.com/api/v1/labs?open_status=bogus"
```

**实际结果 vs 预期结果**
- 实际：`HTTP 500`
- 预期：`HTTP 400` + 文案

**根因定位**
`apps/api/src/modules/labs/labs.service.ts:79-82`
```ts
if (query.open_status) where.openStatus = query.open_status as never;
if (query.verification_status) {
  where.verificationStatus = query.verification_status as never;
}
```
与 D-2 同源：`as never` 无运行时校验，非法枚举值抛 `PrismaClientValidationError` → 500。

**建议修法**
同样用 `pickEnum()` 收敛（`open_status` ∈ `open|closed|maintenance`，`verification_status` ∈ `verified|pending_verification`）。

---

### 【一般】D-4 `GET /api/v1/experiment-requests` 完全忽略 `status` 与 `sla_overdue` 查询参数

**涉及页面或接口**
- `GET /api/v1/experiment-requests`（管理员工作台 `AdminHomePage.tsx:24-25`、学生申请页 `AdminRequestsPage.tsx:38`）
- 前端：`services/resources.ts:201` 的 `requestsApi.list()`

**复现步骤**
1. 管理员 `POST /api/v1/experiment-requests/:id/approve` 通过一条申请
2. 再 `GET /api/v1/experiment-requests?status=pending`
3. 观察返回

**实际结果 vs 预期结果**
- 实际：`total=2`，返回的 2 条里包含 `status:"rejected"` 和 `status:"approved"` 的记录 —— `status=pending` 被静默忽略；`sla_overdue=true` 同样被忽略（返回全部记录）
- 预期：`status=pending` 只返回待审记录；`sla_overdue=true` 只返回超期记录
- 对用户的影响：
  - `AdminHomePage.tsx:25` 用 `requestsApi.list({ sla_overdue: true, page: 1, limit: 1 })` 的 `total` 来显示「超期未审学生申请 N 条」告警。因为过滤失效，这个数字**实际是全部申请数**，一旦有超期申请就必然显示，且数字偏大
  - `AdminHomePage.tsx:24` 用 `requestsApi.list({ status: 'pending', page: 1, limit: 20 })` 统计「待审申请」数 —— 数字同样偏大，已审核的单子仍算进待审
  - `AdminRequestsPage.tsx:38` 的 `requestsApi.list({ page: 1, limit: 100 })` 是全量拉取后在**前端**过滤（`:91` `shown = items.filter(...)`），所以该页面的状态 TAB 本身能用；但它只拉 100 条，超过 100 条时前端过滤会漏数据

**根因定位**
`apps/api/src/modules/experiment-requests/experiment-requests.service.ts:34-38`
```ts
async list(actor: AuthUser, query: Record<string, string | undefined>) {
  const { page, limit, skip } = parsePage(query.page, query.limit);
  const where: Prisma.ExperimentRequestWhereInput = { deletedAt: null };
  if (actor.role === "student") where.userId = actor.id;
  // ← 此处从未读取 query.status / query.sla_overdue
```
对照：`reservations.service.ts:180-195` 的 `buildWhere` 有完整的 `status` / `reason_code` 收敛逻辑，实验申请模块完全缺失。

**建议修法**
在 `list()` 里补齐筛选，并复用已有的状态枚举：
```ts
const status = (query.status ?? "all").trim();
if (status && status !== "all") {
  if (!["pending","approved","rejected","withdrawn","completed"].includes(status))
    throw Errors.validation(`未知的状态筛选：${status}`);
  where.status = status as never;
}
if (query.sla_overdue === "true") where.slaOverdue = true;
```
注：`sla_overdue` 是**库里真实存在的布尔列**（`schema.prisma:365`，由 `reconcile.service.ts:139` 的 `sla_scan` 定时任务写入），只是 list 接口没暴露出来。

---

### 【轻微】D-5 前端 `GET /v2/assessments` 会被路由匹配成 `POST /v2/assessments`

**涉及页面或接口**：`apps/web/src/services/v2.ts:83`

**复现步骤**
直接 `GET https://dt.ty2c.com/api/v1/v2/assessments` → 404（后端只定义了 POST，见 `apps/api/src/modules/v2/v2.controller.ts`）

**实际结果 vs 预期结果**
- 实际：前端 `v2Api.createAssessment` 调用的是 `POST /v2/assessments`，**功能正常**，本次走查实测 POST 返回 201，功能无缺陷
- 但路由设计上 `GET /v2/assessments` 与 `GET /v2/records/:id/assessments` 语义不同却极易混淆；`v2.ts` 里同时存在 `assessments(recordId)`（GET `/v2/records/${id}/assessments`）和 `createAssessment`（POST `/v2/assessments`），两个方法名只差一个词

**根因定位**
`apps/web/src/services/v2.ts:83` 与 `apps/web/src/services/v2.ts:87` 命名相近，非代码缺陷，属可读性/易用性问题。

**建议修法**
把 `v2.ts:83` 的方法名改为 `createAssessment` → 保持，或重命名为 `postAssessment` 明确区分；并确认前端没有任何地方用 GET 调 `/v2/assessments`（本次全量扫描 154 处前端调用，未发现 GET 调用点，仅为路由探测噪音）。

---

### 【轻微】D-6 教师注册需自备「合法校验位」的 18 位身份证号，且错误提示把校验位失败说成「格式不对」

**涉及页面或接口**：`POST /api/v1/auth/register`、`apps/web/src/pages/RegisterPage.tsx`

**复现步骤**
1. 打开注册页，选「教师」，填入 18 位数字但校验位不对的身份证号（如 `110101199001011234`）
2. 提交

**实际结果 vs 预期结果**
- 实际：返回 `{"code":40001,"message":"账号应为 18 位身份证号码"}` —— 但用户填的**确实是 18 位数字**，文案具有误导性
- 预期：文案应区分「长度/格式不对」与「校验位不对」，或至少说明「请核对身份证号码」
- 背景：`apps/api/src/common/utils/g-principal.ts:20` 的 `normalizeIdPrincipal()` 会做出生日期有效性与 ISO 7064 校验位双重校验，任何一项不过都返回 `null`，最终落到 `auth.service.ts` 的统一文案

**根因定位**
- `apps/api/src/common/utils/g-principal.ts:17-22`（校验位与出生日期校验，返回值不区分失败原因）
- `apps/api/src/modules/auth/auth.service.ts:151`（统一文案「账号应为 18 位身份证号码」）

**建议修法**
`normalizeIdPrincipal` 区分失败原因（格式 / 出生日期 / 校验位），`auth.service.ts` 按原因给出对应文案。这纯属体验问题，**不阻断注册流程**。

---

## 二、观察点（经核实**不构成缺陷**，记录以免误判）

| 编号 | 现象 | 核实结论 |
|---|---|---|
| O-1 | `GET /api/v1/v2-ext/consent`、`/v2-ext/lab-floor-plan`、`/v2-ext/parent-feedback`、`/v2-ext/project-lifecycle` 全部 404 | **正常**。这些是控制器前缀前缀，后端在该前缀下另有子路由（`/records`、`/plans`、`/subscriptions` 等）。逐个探测子路径全部 200（`consent/records`、`consent/overview`、`consent/queue`、`consent/agreement`、`parent-feedback/subscriptions`、`parent-feedback/feedback`、`lab-floor-plan/plans`、`lab-floor-plan/history`、`project-lifecycle/templates|proposals|advisors|teams|defenses` 全部 200）。前端 `suite.ts` 用的也是带子路径的完整路径 |
| O-2 | `GET /api/v1/stats/activity-counts/corrections` 404 | **正常**。该接口只定义了 POST（`stats.controller.ts:20`），前端 `resources.ts` 也用 POST |
| O-3 | `GET /api/v1/v2/assessments` 404 | **正常**。只定义 POST，见 D-5 |

---

## 三、走查覆盖情况（已走通的流程）

| 角色 | 覆盖路径 | 结果 |
|---|---|---|
| 注册 | 学生注册、教师注册（教师需合法校验位身份证）、注册状态查询、管理员审批注册 | ✅ 全通，状态正确同步（pending→approved），审核后可登录 |
| 学生 | 登录 → 找实验室（27 间 open）→ 提交自主实验申请 → 列表/详情 → 撤回（仅 pending 可撤回，已通过返回 409「仅待审申请可撤回」）→ 提交留言 → 发布成果 → 申请删除成果 → 报名课程 | ✅ 全通 |
| 教师 | 登录 → 提交预约 → 查看自己的预约 | ✅ 全通；`TeacherSchedulePage` 只显示本人预约，与 `buildWhere` 一致 |
| 管理员 | 实验室 CRUD（建/删）→ 课程建/发布/删 → 预约审核（通过）→ 申请审核（通过/驳回，驳回需六档 reason_code）→ 留言回复 → 教程文案存草稿 → 账号停用/启用 → 回收站批量删除/恢复 | ✅ 全通，审核轨迹 `ops_reservation_events` 正确留痕 |
| 公开首页 | `/public/overview` 匿名可用（27 实验室 + 楼层聚合 + 3 条成果）→ 匿名访问 `internet_public` 成果详情 200，`school_only` / `consent=unverified` 正确 404 | ✅ 全通 |
| 权限边界 | 学生改他人用户 / 提权 / 改他人成果 / 标记他人通知已读 —— 全部 403 或 404（不泄露存在性） | ✅ 无越权 |
| 幂等/冲突 | 同 client_token 同 body 重放 → 幂等返回同一条；同 token 不同 body → 40913；同房同时段 → 40909 | ✅ 符合 SPEC §12 |
| 错误处理 | 非法 JSON / 数组 body / 空 body / 未知 method → 全部 400/404，无 500 | ✅ 良好 |

**未发现问题的方面**：无路径拼写不一致（154 处前端调用全量静态比对，后端 90 条路由全部匹配）、无缺字段导致前端崩溃、无越权、无 500（除 D-2/D-3 的枚举参数）。

---

## 四、测试数据清理结果

**造了什么**（全部为 `zz`/`走查` 前缀的测试数据，造完即用、用完即删）

| 类型 | 标识 | 数量 | 清理方式 |
|---|---|---|---|
| 学生账号 | `高一(1)班 zztest01` | 1 | API `DELETE /users/{id}`（软删） |
| 教师账号 | `110101199001011237`（zzteacher01） | 1 | API `DELETE /users/{id}`（软删） |
| 管理员账号 | `zztest_admin`（走查测试管理员） | 1 | API `DELETE /users/{id}`（软删） |
| 实验申请 | `zz走查测试申请`、`zz走查驳回用例` | 2 | API `POST /recycle-bin/batch-delete`（module=experiment_requests） |
| 预约记录 | 5 条（含实验申请联动生成的占用行、课程占用行） | 5 | API `DELETE /reservations/{id}/record` |
| 课程 | `zz走查测试课程` | 1 | API `POST /recycle-bin/batch-delete`（module=courses） |
| 课程报名 | 1 条 | 1 | API `POST /recycle-bin/batch-delete`（module=enrollments） |
| 实验室 | `zz走查测试实验室`（room_code ZZ999） | 1 | API `POST /recycle-bin/batch-delete`（module=labs） |
| 学生成果 | `zz走查测试成果`、`zz走查公开性测试` | 2 | API `POST /recycle-bin/batch-delete`（module=showcases） |
| 留言反馈 | `zz走查测试留言` | 1 | API `POST /recycle-bin/batch-delete`（module=feedback） |
| 成果删除申请 | 1 条 | 1 | 直连 DB `DELETE FROM showcase_deletion_requests` |
| 教程文案 | `panel/zztest` | 1 | 直连 DB `DELETE FROM v2_guide_contents`（回收站不支持该类型） |
| 派生数据 | 通知 10 / 审计 26 / 预约事件 3 / 预约 meta 3 / 成长会话 1 / 回收站快照 10 / 邮件投递 2 / 幂等键 5 / 删除审计 10 | — | 直连 DB 清理（引用已删账号，无 API 入口） |

**清理后核验**（线上 DB 直查，全部为 0）

```
users(zz 前缀)             0      notifications(zz)          0
audit_logs(zz)             0      ops_reservation_events(zz) 0
ops_reservation_meta(zz)   0      v2_sessions(zz)            0
v2_recycle_bin(zz)         0      email_deliveries(zz)      0
idempotency_keys(zz)       0      v2_deletion_audit(zz)     0
```

**基线复原核验**（与走查开始时对比）

| 指标 | 走查前 | 走查后 | 结论 |
|---|---|---|---|
| labs（存活） | 27 | 27 | ✅ 一致 |
| users（存活） | 6 | 6 | ✅ 一致（存活的是原有的 石馨玉/肖瀚/张三/陈峻节/admin 等 6 个账号） |
| showcases（存活） | 3 | 3 | ✅ 一致 |
| reservations（存活） | 0 | 0 | ✅ 一致 |
| courses / feedbacks / experiment_requests / enrollments（存活） | 0 | 0 | ✅ 一致 |
| notifications（总数） | 17 | 17 | ✅ 一致 |
| `/api/v1/health` | 200 db=up | 200 db=up | ✅ 服务正常 |
| `/api/v1/public/overview` | labs 27 / showcases 3 | labs 27 / showcases 3 | ✅ 一致 |

**说明**：`users` 表总行数 307、其中 301 行是 2026-11-13/14 更早的走查批次留下的历史软删记录，**非本次走查产生**，本次未触碰。已确认本次仅新增并删除了 3 个测试账号（`deleted_at` 落在 `2026-11-21 09:11` 区间）。

全程未重启服务、未修改线上代码、未执行部署。仅执行了必要的 SELECT 与针对自造数据的 DELETE。
