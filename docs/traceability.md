# 需求追溯表

用途：功能 ID → PRD 章节 → 页面/路由 → OpenAPI → 验收 ID。  
状态取值：**文档已定义 / 待开发 / 待实测**。文档完成不等于系统验收完成。  
OpenAPI 前缀均为 `/api/v1`。页面路由以 `docs/uiux.md` 稳定名为唯一权威：管理员 `/admin/*`，一体机 `/kiosk/courses`，学生活动 `/student/courses`。禁止 `/staff/*`、`/kiosk/events`。  
占用 `source=open_course`（禁止 `course`）。课程状态含 `signup_closed`（禁止课程态 `closed`）。幂等冲突 40913。

---

## MVP 功能

| F-ID | 名称 | PRD 章节 | 路由（uiux / 约定） | OpenAPI path | 验收 ID | 范围 | 状态 |
|---|---|---|---|---|---|---|---|
| F-01 | 账号导入与安全 | 权限矩阵与账号安全 | `/login`；人员导入在 `admin-migration` | POST `/auth/login` POST `/auth/change-password` GET `/auth/me` POST `/auth/kiosk/heartbeat` POST `/auth/kiosk/logout` GET/POST `/users` POST `/users/import` GET/PATCH/DELETE `/users/{id}` | AC-A-02 AC-C-01…AC-C-08 AC-K-05 | MVP | 文档已定义 / 待开发 |
| F-02 | 房间/节次/假期主数据与核验 | 主数据与迁移切换 | `admin-labs` `/admin/labs`；选房 `teacher-reservation-new` | GET/POST `/labs` PATCH `/labs/{id}` GET/POST `/periods` PATCH `/periods/{id}` GET/POST `/holidays` PATCH/DELETE `/holidays/{id}` | AC-B-01…AC-B-04 AC-F-03 | MVP | 文档已定义 / 待开发 |
| F-03 | 既有数据迁移核对与切换 | 主数据与迁移切换 | `admin-migration` `/admin/migration` | POST/GET `/migrations/batches` GET `/migrations/batches/{id}` POST `.../review` `.../commit` `.../cutover`；审计 GET `/audit-logs` | AC-B-05…AC-B-08 AC-A-03 | MVP | 文档已定义 / 待开发 |
| F-04 | 统一占用与冲突、幂等 | 统一占用与冲突检测规则 | `teacher-reservation-new` `/teacher/reservations/new`；冲突日历 `admin-labs` | POST `/reservations` POST `/experiment-requests` POST `/courses/{id}/publish` PATCH `/courses/{id}`（client_token） | AC-D-07 AC-D-08 AC-E-01…AC-E-08 AC-G-08…AC-G-10 | MVP | 文档已定义 / 待开发 |
| F-05 | 教师预约与审核全生命周期 | 状态机 A；三端流程-教师/实验员 | `admin-dashboard` `/admin/home`；`admin-reservations` `/admin/reservations`；`teacher-reservation-new` | GET/POST `/reservations` GET/DELETE `/reservations/{id}` POST `.../approve` POST `.../reject` | AC-D-01…AC-D-09 AC-K-01 AC-K-03 | MVP | 文档已定义 / 待开发 |
| F-06 | 学生自主实验申请与 SLA | 状态机 B | `student-home` `/student/home`；`student-request-new`；`admin-dashboard` `/admin/home` | GET/POST `/experiment-requests` GET `/{id}` POST `.../approve` `.../reject` `.../withdraw` | AC-F-01…AC-F-07 AC-K-02 | MVP | 文档已定义 / 待开发 |
| F-07 | 开放课发布占位与报名 | 状态机 C | `admin-courses` `/admin/courses`；`student-courses` `/student/courses`；`kiosk-courses` `/kiosk/courses` | GET/POST `/courses` GET/PATCH `/courses/{id}` POST `.../publish` GET/POST `.../enrollments` DELETE `.../enrollments/{enrollment_id}` | AC-E-03 AC-E-04 AC-E-07 AC-E-08 AC-G-01…AC-G-12 AC-K-04 | MVP | 文档已定义 / 待开发 |
| F-08 | 站内信与待办角标 | 通知反馈机制 | 顶栏铃铛；`admin-dashboard` `/admin/home` | GET `/notifications` GET `/notifications/unread-count` POST `/{id}/read` POST `/read-all` | AC-F-05 AC-F-06 AC-D-02 AC-K-05 | MVP | 文档已定义 / 待开发 |
| F-09 | 轻量成果墙（管理员直发/下架） | 成果墙、开展次数与导出 | `admin-showcases` `/admin/showcases`；`student-showcases` | GET/POST `/showcases` POST `/{id}/publish` POST `/{id}/unpublish` POST `/uploads` | AC-A-03 AC-I-01…AC-I-05 AC-I-10 | MVP | 文档已定义 / 待开发 |
| F-10 | 开展次数去重统计与校正审计 | 开展次数（F-10） | `admin-dashboard` / `admin-showcases` 内页 | GET `/stats/activity-counts` POST `/stats/activity-counts/corrections`；审计 GET `/audit-logs` | AC-D-04 AC-I-06…AC-I-09 | MVP | 文档已定义 / 待开发 |
| F-11 | Excel 导出 | Excel 导出（F-11） | `admin-export` `/admin/export` | GET `/exports/{resource}` | AC-A-03 AC-J-01 AC-J-02 | MVP | 文档已定义 / 待开发 |
| F-12 | 三端响应式与一体机 | 三端 + 一体机操作流程 | `kiosk-login` `/kiosk/login`；`kiosk-courses` `/kiosk/courses`；`student-home`；`admin-dashboard`；`teacher-reservation-new` | 登录与报名同上；静态资源离线 | AC-H-01…AC-H-06 AC-K-04 | MVP | 文档已定义 / 待开发；真机 **待实测** |
| F-13 | 上线保障 | 非功能需求；附录 A | 无独立菜单 | 备份与任务为运维；健康检查 GET `/health` | AC-J-03 AC-J-04 AC-J-05 AC-K-05 | MVP | 文档已定义；演练/压测/UAT **待实测** |

健康检查 GET `/health` 支撑 F-13，无单独功能 ID。

---

## Backlog（无正式菜单）

下列行 **不得** 出现在正式菜单、路由或「MVP 已完成」清单。

| ID | 名称 | PRD 章节 | 路由 | OpenAPI | 验收 ID | 范围 | 状态 |
|---|---|---|---|---|---|---|---|
| B-01 | 教师提交成果草稿 | Backlog | **无正式菜单** | 无 | AC-A-02（负向：菜单不可见） | Backlog | 文档已定义 / 不做本期 |
| B-02 | 教师对学生申请协办意见 | Backlog | **无正式菜单** | 无 | AC-A-02 | Backlog | 文档已定义 / 不做本期 |
| B-03 | 通知草稿群发 | Backlog | **无正式菜单** | 无 | AC-A-02 | Backlog | 文档已定义 / 不做本期 |
| B-04 | 成果完整封面工作流 | Backlog | **无正式菜单** | 无（轻量上传走 F-09） | AC-A-02 | Backlog | 文档已定义 / 不做本期 |
| B-05 | 外校共享报名 | Backlog；明确不做 | **无正式菜单** | 无 | AC-A-02 | Backlog | 文档已定义 / 不做本期 |
| B-06 | SSO / 企微 / 短信 | Backlog；明确不做 | **无正式菜单** | 无（预留字段不接） | AC-A-02 | Backlog | 文档已定义 / 不做本期 |
| B-07 | 学期复制课表、多节次套餐 | Backlog | **无正式菜单** | 无 | AC-A-02 | Backlog | 文档已定义 / 不做本期 |

负向验收：AC-A-02 覆盖「打开三角色菜单看不到 B-*」。

---

## 契约补丁（2026-10-27 已进 OpenAPI）

- `/holidays`、`/holidays/{id}`：假期表配置（F-02 / F-06）
- `/stats/activity-counts`、`/stats/activity-counts/corrections`：开展次数去重与校正（F-10）
- 改密、kiosk 心跳/退出、迁移批次、课程 signup_*、下架 unpublish、uploads、jobs 已列路径

已通过预约取消：教师撤回 pending 走 DELETE；approved 取消须实验员确认并写审计（见 openapi `/reservations/{id}` 描述）。
