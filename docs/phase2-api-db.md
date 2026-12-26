# Phase 2 — API / DB 细化设计

文档状态：document-aligned（2026-10-27）  
范围：只细化 API 与数据库落地步骤。**禁止**创建 `apps/` 业务模块、禁止 migrate、禁止宣称可上线。  
权威顺序：`docs/SPEC-LOCK.md` > `docs/openapi.yaml` + `docs/uiux.md` 稳定路由 > `docs/architecture.md` > `docs/PRD.md`  
契约路径前缀：`/api/v1`（OpenAPI `servers.url` 已含前缀，下文写相对路径）。  
逻辑 schema 草案：`docs/schema-draft.prisma`（**尚未 migrate**）。

本文件不改锁定枚举。用户补丁必须保留：

| 补丁 | 落地 |
|------|------|
| 可约 | `open_status=open AND verification_status=verified` |
| 重复 `room_code` | HTTP 409 + **40915**（PG `23505` 映射，禁止 500） |
| 未核验改 open，或请求体传 `verified_by`/`verified_at` | **40001** |
| occupancy `source` | `teacher \| experiment_request \| open_course \| legacy_migration`；禁止 `course` |
| 课程态 | `draft \| published \| signup_closed \| completed \| cancelled`；禁止课程 `closed` |
| 教师首页 | 仅 `/teacher/schedule`；禁止 `/teacher/home`（本文件不新增该路由） |

系统状态：文档口径已允许开工；代码未开始；btree_gist 探针 / 真机 / 恢复演练 / 压测 / UAT **待执行**。本文件对齐不等于可上线。

---

## 0. 横切约定

### 0.1 鉴权

| 层 | 规则 |
|----|------|
| JWT | HS256；payload 含 `sub=user.id`、`role`、`token_ver`、`iat`、`exp`（8h）。无 refresh。 |
| 校验 | 用户存在、`status=active`、`deleted_at IS NULL`、JWT `token_ver` 等于库内值。失败 **40101**。 |
| 首登 | `must_change_password=true` 时，除 `GET /auth/me` 与 `POST /auth/change-password` 外一律 **40301**（`reason=MUST_CHANGE_PASSWORD`）。 |
| kiosk | 登录时建 `kiosk_sessions`。后续 kiosk 请求必须 `Authorization` + `X-Kiosk-Session`。校验 `revoked_at IS NULL AND now() < expires_at AND now() - last_seen_at < 15 minutes`，通过则刷新 `last_seen_at`。失败 **40101**。普通 Web 不带该头、不走该表。 |
| 角色 | 不匹配 **40301**。一体机不是第四角色，是 student 覆盖层。 |
| 缓存 | 认证与含个人数据的 JSON：`Cache-Control: no-store`。 |
| HTTPS | 全站 443；80 仅 301。本设计不接受 HTTP 降级。 |

Guard 顺序（Nest 过滤器之前）：JWT -> token_ver -> must_change_password -> kiosk session（若头存在或路由在 kiosk 前缀）-> 角色。

### 0.2 事务边界通则

- 写占用、报名、发布课程、审核、取消、迁移 commit：单事务。
- `idempotency_keys` 的 `processing` 插入必须与业务同事务。禁止先提交 processing 再开第二事务写业务。
- 通知与占用同事务。`dedupe_key` UNIQUE 冲突视为已发送，吞掉第二次。
- Prisma `$transaction` 超时建议 10s；EXCLUDE / CAS 走 `$executeRaw` / `$queryRaw`，不把 GiST 交给 Prisma schema 生成。

### 0.3 幂等协议（提交类必带 `client_token`）

适用：`POST /reservations`、`POST /experiment-requests`、`POST /courses/{id}/enrollments`、`POST /courses/{id}/publish`。OpenAPI 已补 `PublishCourseRequest`，`client_token` 必填。

`request_hash = SHA-256(method + " " + path + "\n" + canonical_json(body_without_token))`

步骤：

1. 缺 token -> **40001**。
2. 同事务 `INSERT idempotency_keys (user_id, client_token, endpoint, request_hash, state='processing')`，`status_code/response_json` 可空。
3. 主键冲突：
   - 同 `endpoint` + 同 `request_hash` + `completed`：原样返回首次 `status_code` + `response_json`，不插第二条业务行。
   - 同键 + `processing`：**40914**。客户端用原 token 重试，等待上限 10 秒仍 processing 继续 40914。
   - `endpoint` 或 `request_hash` 不同：**40913**。
4. 业务成功或确定性失败（40909/40910/40911/40912/40001 中与业务规则相关的）回写 `state=completed`、`status_code`、`response_json` 后提交。
5. 崩溃回滚：processing 随事务消失。禁止拆事务。运维若见残留 processing（不应发生），reconcile 将超过 15 分钟的标 `failed`；默认实现不允许拆事务。
6. 无 TTL。新主动提交新 UUID。

### 0.4 PG 错误码映射（全局 Exception Filter）

实现点：`apps/api/src/common/filters/`（Phase 3 才建文件）。本表是唯一映射。

| PG SQLSTATE | constraint / 判定 | HTTP | code | message |
|-------------|-------------------|------|------|---------|
| `23P01` | `reservations_no_overlap` 或等价 7.2 unique | 409 | **40909** | 该实验室此时段已被占用 |
| `23505` | `labs_room_code_key` / `labs.room_code` | 409 | **40915** | 房间编码已存在 |
| `23505` | `users.principal` | 409 | **40912** 或业务「工号/学号已存在」（OpenAPI 用户创建写 409，实现用 40912 `reason=PRINCIPAL_EXISTS`，禁止当 500） | 工号或学号已存在 |
| `23505` | `idempotency_keys_pkey` | 不直接抛给客户端 | 走 0.3 冲突分支 | |
| `23505` | `enrollments_user_active` | 409 | **40911** | 已报名或已候补 |
| `23505` | `enrollments_one_waitlisted` | 409 | **40910** | 名额已满 |
| `23505` | `school_holidays.date` | 409 | **40912** `reason=HOLIDAY_DATE_EXISTS` | 同一日期已存在 |
| `23505` | `notifications.dedupe_key` | 吞掉 | 视为已发送 | |
| `23514` | `labs_open_requires_verified` CHECK | 400 | **40001** | 未核验房间不得开放 |
| `23514` | `reservations_range_valid` | 400 | **40001** | 时段无效 |
| 其它 `23505` | 未列出的 unique | 409 | **40912** | 不得当 500 |
| 其它 | | 500 | **50000** | 未分类；日志记 SQLSTATE |

禁止：把 `room_code` 冲突当 500；把 exclusion 当 400。

### 0.5 可约判定（写占用前必再判）

```
bookable := lab.deleted_at IS NULL
        AND lab.open_status = 'open'
        AND lab.verification_status = 'verified'
```

教师/学生 `GET /labs`：服务端强制该过滤，忽略试图放宽的 query。管理员可看全部。  
POST/PATCH 占用、申请、发布课程：再读一次 lab，不 bookable -> **40001**（`reason=LAB_NOT_BOOKABLE`）。

### 0.6 节次换算

输入 `date`（Asia/Shanghai 日历日）+ `period_ids[]`。查 `periods`，`starts_at = date + min(starts_local)`，`ends_at = date + max(ends_local)`，存 `timestamptz`。`during = tstzrange(starts_at, ends_at, '[)')`。相邻节次首尾相接不冲突。改 periods 目录不回写历史占用。

---

## 1. 健康 / 认证 / kiosk

| Method | Path | 角色 | 事务 | 步骤与错误 |
|--------|------|------|------|------------|
| GET | `/health` | 无 | 无 | `SELECT 1`。失败仍 200 且 `code=0` 不可；DB 挂则 50000。 |
| POST | `/auth/login` | 无 | 写 last_login；kiosk 另插 session | 限流键 `principal+ip+ua` 10 分钟失败 5 次 -> **42902** `Retry-After: 300`。密码错 **40101**。成功签发 JWT。`device_id` 存在则插入 `kiosk_sessions`（expires = now()+8h，last_seen=now()），响应含 `kiosk_session_id`。 |
| POST | `/auth/change-password` | JWT | 单事务 | 校验旧密；新密哈希；`token_ver+1`；撤销该用户全部 kiosk_sessions。旧 JWT 立即 40101。 |
| GET | `/auth/me` | JWT | 无 | 返回角色与 `must_change_password`。 |
| POST | `/auth/kiosk/heartbeat` | JWT + 头 | 更新 last_seen | 无头或失效 **40101**。 |
| POST | `/auth/kiosk/logout` | JWT + 头 | 写 revoked_at | 客户端必须清本地用户数据。 |

无 `client_token`。无 EXCLUDE。

---

## 2. 用户

全部写接口 **admin**。无自助注册。

| Method | Path | 事务 | 要点 |
|--------|------|------|------|
| GET | `/users` | 无 | 分页；role/keyword/status。 |
| POST | `/users` | 单事务 | principal unique -> 409。默认 `must_change_password=true`。审计。 |
| POST | `/users/import` | 每行尽量独立；重复跳过不整批回滚 | 限流 **42901**（每管理员每小时 10 次，与导出共用计数器或分计数器均可，但不得突破上限）。返回 skipped 明细。 |
| GET | `/users/{id}` | 无 | 40401 |
| PATCH | `/users/{id}` | 单事务 | 停用 / 重置密码 / `force_revoke`：`token_ver+1` 并撤销 kiosk。 |
| DELETE | `/users/{id}` | 软删 | `deleted_at`；`token_ver+1`。 |

---

## 3. 实验室 / 节次 / 假期（F-02，占用的前置）

F-02 未落地前禁止写占用。

### 3.1 Labs

| Method | Path | 角色 | 事务 | 步骤 |
|--------|------|------|------|------|
| GET | `/labs` | 三角色 | 无 | 管理员可按 `open_status`/`verification_status` 过滤。教师/学生强制可约。禁止返回 `labs.status`。 |
| POST | `/labs` | admin | 单事务 | 默认 `closed` + `pending_verification`。请求体含 `verified_by`/`verified_at` -> **40001**（DTO 白名单，多余字段拒绝）。`open_status=open` 且非 verified -> **40001**。`23505` room_code -> **40915**。aliases 写 `lab_aliases`。 |
| PATCH | `/labs/{id}` | admin | 单事务 | 同上白名单。改 `verification_status=verified`：服务端写 `verified_by=actor`、`verified_at=now()`。改 `open`：当时必须已 verified 且 `verified_by/at` 非空，否则 **40001**。CHECK 作为第二道闸。room_code **40915**。 |

禁止列：`status`、`active`。

### 3.2 Periods

| Method | Path | 角色 | 要点 |
|--------|------|------|------|
| GET | `/periods` | JWT | 按 `sort_no`。 |
| POST/PATCH | `/periods` `/periods/{id}` | admin | 改目录不改历史 `reservations.starts_at/ends_at`。 |

### 3.3 Holidays

| Method | Path | 角色 | 要点 |
|--------|------|------|------|
| GET | `/holidays` | admin | `year` 过滤。教师/学生 40301。 |
| POST | `/holidays` | admin | `date` unique -> 40912。供 `addWorkdays`。 |
| PATCH/DELETE | `/holidays/{id}` | admin | 删除影响尚未计算的新申请；已落库 `due_at` 不回算。 |

---

## 4. 统一占用 — 预约（F-04 / F-05）

有效占用：`status IN ('pending','approved') AND deleted_at IS NULL`。区间半开 `[starts_at, ends_at)`。

`source` 写入规则：

| 入口 | source | status 初值 |
|------|--------|-------------|
| POST `/reservations` | `teacher` | `pending` |
| POST `/experiment-requests` | `experiment_request` | `pending` |
| POST `/courses/{id}/publish` | `open_course` | `approved` |
| POST `/migrations/batches/{id}/commit` | `legacy_migration` | 未来有效 `approved`，已结束 `completed` |

禁止 `source=course`。DTO enum 不含该值。

### 4.1 列表 / 详情

| Method | Path | 角色 |
|--------|------|------|
| GET | `/reservations` | student：本人 + 开放课占用只读摘要；teacher：本人；admin：全部。query 含 `source` 枚举四值。 |
| GET | `/reservations/{id}` | 本人或 admin；否则 40301。 |

### 4.2 POST `/reservations`（幂等 + EXCLUDE）

角色：teacher、admin。学生 40301。

同一事务：

1. 校验 `client_token`，插入 processing（0.3）。
2. 读 lab，可约判定，否则 40001。
3. 节次换算；`starts_at < ends_at`。
4. `INSERT reservations`：`source=teacher`，`source_id=NULL`，`status=pending`，`user_id=actor`（admin 代约仍记 actor，备注可写被代约教师，MVP 不另开字段）。
5. `23P01` -> 回写 completed 响应 **40909** 后提交（确定性失败也 completed，避免重试再撞）。
6. 成功：站内信给 admin 待审（dedupe `admin:reservation_pending:{id}`）；回写 201。
7. SELECT 预检只服务 UI，权威是 EXCLUDE。

### 4.3 DELETE `/reservations/{id}`（权限锁定）

本路径覆盖撤回 pending 与取消 approved，不另起服务。

| 调用者 | 允许 | 不允许 |
|--------|------|--------|
| teacher | 本人且 `source=teacher` 且 `status=pending` -> `cancelled` | 取消 approved；操作他人；取消 experiment_request / open_course |
| student | 不得走本路径 | 自主实验走 `POST /experiment-requests/{id}/withdraw` |
| admin | pending 撤回；approved 取消须 `confirm=true` 且 `reason` 非空，写 `audit_logs` | expired/completed -> **40912** |

释放 EXCLUDE：改 `cancelled`（或 `deleted_at` 不用于此路径）。open_course 占用随课程取消路径改，不让教师 DELETE。

### 4.4 审核

| Method | 角色 | 事务 |
|--------|------|------|
| POST `/reservations/{id}/approve` | admin | pending -> approved。EXCLUDE 仍覆盖 approved，无需新插行。非 pending -> 40912。通知申请人。 |
| POST `/reservations/{id}/reject` | admin | pending -> rejected，释放占用。`reason` 展示：`SAFETY_REJECT` 不得显示成冲突驳回。 |

---

## 5. 学生自主实验（F-06）

`due_at = addWorkdays(now, 2, school_holidays)`，截止第 2 个工作日 23:59:59 Asia/Shanghai。周五 16:00 -> 下周二 23:59:59。周末/假期提交从下一工作日起算。

| Method | 角色 | 事务与步骤 |
|--------|------|------------|
| GET `/experiment-requests` | student 本人；admin 全部 | 含 due_at、sla_overdue |
| POST `/experiment-requests` | student | 幂等。可约判定。同事务插 `experiment_requests` + `reservations`（source=experiment_request, pending, source_id=request.id）。EXCLUDE 40909。通知 admin。同一学生同一未来时段已有在途 pending -> 40912。 |
| GET `/{id}` | 本人或 admin | |
| POST `/{id}/approve` | admin | 请求 approved；reservation pending->approved。非 pending 40912。 |
| POST `/{id}/reject` | admin | 请求 rejected；reservation rejected。占位释放。reason 必填。 |
| POST `/{id}/withdraw` | student 本人 | pending 才允许。请求 withdrawn；reservation cancelled。他人 40301。 |

学生不得 DELETE `/reservations/{id}` 来撤申请。

---

## 6. 开放课与报名（F-07）

课程状态机：`draft -> published -> signup_closed -> completed`；任意未完成可 `cancelled`。禁止课程态 `closed`。

报名窗口：`signup_open_at <= now() < signup_close_at` 且 `status=published`。`signup_*` 不参与占用与 24h 取消。24h 边界用 `courses.starts_at`：`now() + 24h <= starts_at` 允许（恰好 24h 允许）。

### 6.1 课程写

| Method | 角色 | 事务 |
|--------|------|------|
| GET `/courses` | JWT；学生默认看不到 draft | |
| POST `/courses` | admin | 草稿。**不**插 reservations。换算 starts/ends。signup_close 必须晚于 signup_open。 |
| GET `/courses/{id}` | JWT | draft 仅 admin |
| PATCH `/courses/{id}` | admin | 必须带 `version`；不一致 40912 `STALE_VERSION`。成功 version+1。草稿可改房间/时间。已发布改房间/时间：同事务更新 reservation 并再走 EXCLUDE，冲突 40909。已有 enrolled/waitlisted 禁止改房间/时间（40912 `COURSE_HAS_ENROLLMENTS`）。容量不得低于 enrolled_count（40912）。降容量不踢人；已有候补不因编辑转正。 |
| POST `/courses/{id}/publish` | admin | 见下。 |

### 6.2 发布（同事务占房）

1. 幂等（0.3；endpoint=`POST /courses/{id}/publish`）。
2. 行锁课程 `SELECT ... FOR UPDATE`。非 draft -> 40912。
3. 可约判定。
4. `INSERT reservations` source=`open_course` status=`approved` source_id=`course.id`。23P01 -> 40909 整单回滚。
5. `courses.status=published`，`reservation_id=...`，version+1。
6. 通知（课程发布）。报名截止 **不** 改 reservation。

### 6.3 报名 POST `/courses/{id}/enrollments`

角色：student（含 kiosk）。必带 `client_token`。

同一事务，禁止先读再写容量：

1. 幂等 processing。
2. 课程必须 published 且报名窗口内，否则 40912。
3. CAS：
   ```
   UPDATE courses
   SET enrolled_count = enrolled_count + 1
   WHERE id = $1 AND deleted_at IS NULL AND status = 'published'
     AND enrolled_count < capacity
   RETURNING *;
   ```
4. CAS 1 行：`INSERT enrollments status=enrolled`。`enrollments_user_active` 冲突 -> 40911（需回滚 CAS，故唯一冲突时整事务回滚后返回 40911；若已有 cancelled 行则新插 enrolled，不 UPDATE 旧行以免搅乱审计，允许多行历史）。
5. CAS 0 行：`INSERT status=waitlisted`。`enrollments_one_waitlisted` 冲突 -> 40910。
6. 通知报名成功或进入候补。

kiosk：同一套接口，额外 session 头。

### 6.4 DELETE `/courses/{id}/enrollments/{enrollment_id}`

| 角色 | 24h | 行为 |
|------|-----|------|
| student 本人 | `now()+24h <= starts_at`，否则 40912 | waitlisted -> cancelled，不改 count。enrolled -> cancelled 且 count-1；若有 waitlisted，同事务改为 enrolled 且 count+1，通知转正（dedupe `user:waitlist_promoted:{enrollment_id}`）。 |
| admin | 不受 24h | 同事务与转正；审计原因必填。 |

cancelled 后：只要窗口仍开、课程未结束、容量/候补规则允许，**新 client_token** 可重报。禁止永久 `(course_id,user_id)` UNIQUE。

候补转正不另开公开接口。

---

## 7. 成果 / 上传 / 可见性（F-09）

| Method | 角色 | 要点 |
|--------|------|------|
| GET `/showcases` | JWT；可见性过滤 | `school_only` 必须登录。`campus_network_readonly` 另由 nginx IP allowlist，应用层仍要登录本校。`internet_public` 默认关。 |
| POST `/showcases` | admin | MVP 无教师草稿。默认 school_only + pending_review。 |
| POST `/{id}/publish` | admin | `contains_minors=true` 且 `consent_status!=verified` 禁止 `internet_public` -> 40912。公开页不得输出姓名与原图。 |
| POST `/{id}/unpublish` | admin | 必须写审计。 |
| POST `/{id}/reject` | admin | reason 必填。 |
| POST `/uploads` | admin（OpenAPI 写登录用户；SPEC 锁定 admin） | 读魔数：JPEG/PNG/WebP/`%PDF-`。拒绝双扩展、路径穿越、exe/js/html/svg 脚本。随机 `storage_key`，目录 `./data/uploads`（Web 根外）。>10MB 或魔数不符 **40001**。 |

---

## 8. 通知 / 审计 / Flag / Jobs

| Method | 角色 | 要点 |
|--------|------|------|
| GET `/notifications` | JWT 本人 | unread_only |
| GET `/notifications/unread-count` | JWT | |
| POST `/notifications/{id}/read` | 本人 | |
| POST `/notifications/read-all` | 本人 | |
| GET `/audit-logs` | admin | append-only，无 DELETE |
| GET `/jobs` | admin | reconcile_runs + leases 只读 |
| GET `/feature-flags` | JWT | 按用户计算 rollouts |
| PUT `/feature-flags` | admin | |

通知插入：`ON CONFLICT (dedupe_key) DO NOTHING`。

---

## 9. 迁移（F-03）

staging **不占** 正式房间。

| Method | 角色 | 事务 |
|--------|------|------|
| GET/POST `/migrations/batches` | admin | POST 只写 staging + 校验报告（重复 room 别名、EXCLUDE 预演 SELECT）。 |
| GET `/migrations/batches/{id}` | admin | |
| POST `.../review` | admin | 写 reviewed_by/at。未 review 不得 commit。 |
| POST `.../commit` | admin | 单事务：未来有效行 `reservations` source=`legacy_migration` status=`approved`；已结束 `completed`。23P01 -> 40909 整批回滚。实307 与理化生虚拟不得擅自合并，别名进 `lab_aliases`。 |
| POST `.../cutover` | admin | 只记 cutover_by/at，不再插占用。 |

未经核对不得正式占用。

---

## 10. 统计与导出（F-10 / F-11）

### 10.1 开展次数

`GET /stats/activity-counts`（admin）：

```
auto_count = COUNT(DISTINCT (source, COALESCE(source_id, group_id, id)))
             FILTER (WHERE reservations.status = 'completed' AND deleted_at IS NULL)
```

开放课一门课计 1 次（`source=open_course` + `source_id=course_id`）。同一 `group_id` 多节次只计 1。禁止 `COUNT(*)` 行累加。

`corrected_count`：最新一条 `audit_logs.action=activity_count_correction` 的 `to_value`；无则等于 auto_count。

`POST /stats/activity-counts/corrections`：写审计（from_value, to_value, reason, actor, time）。from_value 必须等于当前展示值，否则 40912，防覆盖。

### 10.2 导出

`GET /exports/{resource}` resource ∈ `reservations|experiment-requests|enrollments|users`。admin。exceljs 流式。上限 10000。单元格以 `=+@-` 或控制符开头则前缀 `'`。限流 **42901**。不在浏览器生成权威报表。

---

## 11. Reconcile jobs（进程内，单实例）

频率 5 分钟 + 启动 catch-up。租约 4 分钟：`UPDATE reconcile_leases SET owner_id=$1, lease_until=now()+4min WHERE job_name=$2 AND lease_until < now() RETURNING *`。抢不到则跳过。

| job_name | 更新谓词 | 副作用 |
|----------|----------|--------|
| sla_scan | experiment_requests pending AND due_at < now() 且 sla_overdue=false -> true | 通知 `admin:sla_overdue:{request_id}` 一次 |
| reservation_expire | reservations pending AND starts_at < now() -> expired | 释放 EXCLUDE |
| occupancy_complete | reservations approved AND ends_at <= now() -> completed | |
| course_close | courses published AND signup_close_at <= now() -> **signup_closed** | **不**释放 reservation |
| course_complete | courses IN (published, signup_closed) AND ends_at <= now() -> completed | 同步 occupancy_complete |

失败：retry_count+1；admin 告警 `admin:job_failed:{job_name}:{run_date}` 同一天一次。  
读写路径可对明显过期行补算单行，仍以 job 为准。  
本设计不把「job 已跑过」写成验收通过。

---

## 12. 错误码总表（实现过滤器）

| code | HTTP | 触发 |
|------|------|------|
| 0 | 200/201 | 成功 |
| 40001 | 400 | 校验；缺 client_token；未核验 open；请求体 verified_by/at；LAB_NOT_BOOKABLE；上传魔数 |
| 40101 | 401 | JWT / kiosk session |
| 40301 | 403 | 角色；首登改密；教师取消 approved；学生 DELETE reservations |
| 40401 | 404 | 资源不存在或软删 |
| 40909 | 409 | `23P01` 或 7.2 unique |
| 40910 | 409 | 正报满且候补占用 / `enrollments_one_waitlisted` |
| 40911 | 409 | `enrollments_user_active` |
| 40912 | 409 | 状态机、24h、STALE_VERSION、COURSE_HAS_ENROLLMENTS、容量低于已报、假期重复、principal 重复（实现注明 reason） |
| 40913 | 409 | 同 token 不同 hash/跨接口 |
| 40914 | 409 | processing |
| 40915 | 409 | `23505` on `labs.room_code` |
| 42901 | 429 | 导入/导出 |
| 42902 | 429 | 登录 |
| 50000 | 500 | 未分类 |

---

## 13. Prisma 与手写 SQL 分工

- 逻辑草案：`docs/schema-draft.prisma`（本阶段已落盘，**尚未 migrate**）。
- Phase 3 拷贝到 `apps/api/prisma/schema.prisma` 时不得让 `prisma migrate dev` 单独生成权威约束。
- 手写 `0001_init.sql` 必须包含：
  1. `CREATE EXTENSION IF NOT EXISTS btree_gist;`（失败则整迁移失败，改走 14.2 脚本分支，不得静默无 EXCLUDE）。
  2. `during tstzrange GENERATED ALWAYS AS (tstzrange(starts_at, ends_at, '[)')) STORED`
  3. `EXCLUDE USING gist (lab_id WITH =, during WITH &&) WHERE (status IN ('pending','approved') AND deleted_at IS NULL)`
  4. `CHECK (starts_at < ends_at AND NOT isempty(during))`
  5. `CHECK (open_status <> 'open' OR verification_status = 'verified')`
  6. `enrollments_user_active`、`enrollments_one_waitlisted` 部分唯一
  7. **禁止** `UNIQUE (course_id, user_id)` 全表
  8. `source` CHECK 四值，不含 `course`
  9. `courses.status` CHECK 五值，不含 `closed`
  10. 无 `labs.status` 列

Prisma 7 不支持部分索引与 EXCLUDE：用 `Unsupported("tstzrange")` + 迁移 SQL。

---

## 14. Day-0 btree_gist 探针与 §7.2 降级

状态：**待执行**。不得勾已通过。OPEN-DECISIONS 仍 OPEN。

### 14.1 探针步骤（Phase 3 首次起库）

在隔离环境，记录操作人、时间、原始输出。

```bash
docker compose up -d postgres
# 等待 healthy
docker compose exec postgres psql -U postgres -d app -c "SELECT version();"
docker compose exec postgres psql -U postgres -d app -c "CREATE EXTENSION IF NOT EXISTS btree_gist;"
docker compose exec postgres psql -U postgres -d app -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'btree_gist';"
```

判定：

| 结果 | 动作 |
|------|------|
| `CREATE EXTENSION` 成功且 `pg_extension` 有行 | `OCCUPANCY_MODE=exclude_gist`。执行 7.1 迁移。在 OPEN-DECISIONS 追加运行时记录，**仍保持 OPEN 直至生产库同样成功**。 |
| 权限拒绝 / 扩展不存在 | **停**。不得继续默认 migrate。改 14.2。把失败日志贴进 OPEN-DECISIONS。 |

应用启动：`SELECT 1 FROM pg_extension WHERE extname='btree_gist'`。若配置为 exclude_gist 但扩展缺失 -> 拒绝启动（防止无约束上线）。

### 14.2 降级指针（architecture §7.2，不是默认）

仅探针失败时：

1. 表 `reservation_period_slots(reservation_id, group_id, lab_id, date, period_id)`。
2. `UNIQUE (lab_id, date, period_id) WHERE 父行 status IN ('pending','approved') AND deleted_at IS NULL`。
3. 跨多节次拆多行，同一 `group_id`，同一事务插入。
4. 隔离级别 `REPEATABLE READ`；写前 `SELECT labs WHERE id=$1 FOR UPDATE`。
5. unique 冲突同样映射 **40909**。
6. 开展次数仍按 `group_id` DISTINCT，不按 slot 行累加。

默认实现与测试按 7.1。降级是成本高但可行，不是静默开关。

---

## 15. 目录与实现禁令（给 Phase 3，本阶段不建）

点名（SPEC §14），本阶段 **不要创建**：

- `apps/api/src/modules/*` 业务代码
- `apps/web/src/pages/*`
- 真实 `prisma migrate`

允许本阶段已产出：`docs/phase2-api-db.md`、`docs/schema-draft.prisma`。

前端路由禁令：`/teacher/home`、`/staff/*`、`/kiosk/events`、`/student/events`。教师首页仅 `/teacher/schedule`。

单文件 ≤300 行；controller 不写 Prisma；入口只装配。

---

## 16. 文档对齐自检

| 项 | 结论 |
|----|------|
| 可约双字段 | 对齐 SPEC-LOCK / OpenAPI Lab |
| 40915 / 40001 | 过滤器与 labs 步骤已写 |
| source 无 course | 枚举与 CHECK |
| signup_closed | course_close job 与课程 enum |
| DELETE reservations 权限 | 4.3 表 |
| 候补 1 / 重报 | 部分唯一 + 禁止永久 UNIQUE |
| 恰好 24h | `now()+24h <= starts_at` |
| 幂等 40913/40914 | 0.3 |
| 开展次数 DISTINCT | 10.1 |
| 禁止 /teacher/home | 15 |
| btree_gist | 待执行，非已通过 |

已知文档缺口（不改锁定枚举，记 advisory）：OpenAPI `POST /courses/{id}/publish` 当前无 requestBody `client_token`。本设计按提交类必带执行；Phase 3 开工前须先改 `docs/openapi.yaml` 再写代码。

---

## 17. RoleVerdict（架构师，document-aligned）

```
verdict: pass
blocking: []
advisory:
  - {建议项: "OpenAPI publish 课程补 client_token", 理由: "architecture 16.1 与 SPEC 提交类必带 token；现行 openapi.yaml 的 POST /courses/{id}/publish 无 body。须先改契约再实现。"}
  - {建议项: "btree_gist Day-0 探针待执行", 理由: "OPEN-DECISIONS 仍 OPEN；本文件只写步骤，未跑库。"}
  - {建议项: "用户创建 23505 的业务码", 理由: "OpenAPI 写 409 未给独立码；本设计映射 40912 PRINCIPAL_EXISTS，避免与 40915 混淆。若产品要独立码须走 Team Lead 改 SPEC-LOCK。"}
evidence:
  - {artifact_ref: "docs/phase2-api-db.md", line: "0.4", 说明: "PG 23505 room_code -> 40915；23P01 -> 40909"}
  - {artifact_ref: "docs/phase2-api-db.md", line: "0.5", 说明: "可约 = open AND verified"}
  - {artifact_ref: "docs/phase2-api-db.md", line: "4.3", 说明: "DELETE reservations 教师仅 pending；approved 仅 admin"}
  - {artifact_ref: "docs/schema-draft.prisma", line: "1", 说明: "逻辑草案，注明尚未 migrate，EXCLUDE 不由 Prisma 生成"}
  - {artifact_ref: "docs/phase2-api-db.md", line: "14", 说明: "探针步骤与 §7.2 降级指针；状态待执行"}
```

本裁决只证明文档对齐。代码未开始。系统不可上线。
