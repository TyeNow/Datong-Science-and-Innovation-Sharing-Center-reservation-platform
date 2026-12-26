# Spec 锁定说明（终稿，2026-10-27）

本文件是进开发前的口径冻结。实现以 OpenAPI + UIUX 稳定路由为准；PRD 解释业务；architecture 解释落地。三者冲突时按本表。

## 权威枚举

| 概念 | 唯一取值 | 禁止 |
|---|---|---|
| 占用 source | `teacher` `experiment_request` `open_course` `legacy_migration` | `course` |
| 课程 status | `draft` `published` `signup_closed` `completed` `cancelled` | 课程态 `closed` / `unpublished` |
| 房间 open_status | `open` `closed` `maintenance`（运营可用性） | 把 `pending_verification` 写进 open_status；把房间 closed 当成课程 closed |
| 房间 verification_status | `pending_verification` `verified` | 单字段 `labs.status` / `status=active` |
| 可约判定 | `open_status=open` **且** `verification_status=verified` | 只看 open 或只看 verified |
| 幂等冲突 | 同 token 不同 hash 或跨接口 → **40913**；处理中 → **40914** | 写成 400 |
| 容量低于已报 | **40912** | 写成 400 |
| 重复 room_code | **40915** | 写成笼统 409 或 400；禁止用于工号冲突 |
| 工号/学号已存在 | **40912** `reason=PRINCIPAL_EXISTS` | 写成 40915 或 500 |
| 发布开放课 | `POST /courses/{id}/publish` 必带 `client_token` | 无 body 发布、不走幂等 |
| 未核验房间改为 open，或请求体传 verified_by/verified_at | **40001** | 写成笼统 400 |

## 权威路由（UIUX）

| 角色 | 路径 |
|---|---|
| 管理员 | `/admin/home` `/admin/reservations` `/admin/requests` `/admin/labs` `/admin/courses` `/admin/showcases` `/admin/export` `/admin/migration` |
| 教师 | `/teacher/schedule` `/teacher/reservations/new` |
| 学生 | `/student/home` `/student/requests/new` `/student/courses` `/student/showcases` |
| 一体机 | `/kiosk/login` `/kiosk/courses` `/kiosk/enrollments` |

禁止：`/staff/*`、`/kiosk/events`、`/student/events`。

## 一体机热区

- PC/手机：≥44×44
- 一体机主操作：≥72×72
- 一体机次操作：≥56×56，间距 ≥16px

## 图标

`@ant-design/icons@6.3.4`。Outlined 默认；仅侧栏/底栏当前选中可用 Filled；禁止 TwoTone 与第二套库。

## 验收

`docs/acceptance-matrix.md` **81** 条。状态只允许：文档已定义 / 待开发 / 待实测。真机、恢复演练、UAT 未执行不得勾通过。

## 文档口径 vs 系统状态（禁止代签）

本文件只冻结**文档口径**。总监代写「三方 pass」**无效**，不能当作产品 / 架构 / 设计的独立 RoleVerdict，更不能当作可上线证明。

| 项 | 状态 |
|---|---|
| 文档口径 | 用户已允许开工；契约见 `docs/SPEC.md` v1.1（含 40915 / 40001） |
| 代码实现 | **未开始**（Phase 1.5 Spec 已生成；Phase 2 细化中） |
| 真机 / 恢复演练 / 压测 / 三角色 UAT | **待执行** |
| 房间物理核验（实307 vs 理化生虚拟、13 间清单） | **待学校** |
| btree_gist Day-0 探针 | **待执行** |
| 系统可否上线 | **否** |

用户书面确认前不得进入 Spec 锁定后的开发开工仪式；即使确认，也只允许开工，不允许宣称已通过验收。
