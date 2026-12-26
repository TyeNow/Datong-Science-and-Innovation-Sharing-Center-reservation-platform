# 验收矩阵（可执行用例）

文档状态：文档已定义，**未执行**。任一「待实测 / 待执行验收」行不得写成已通过。  
证据分级：自动化结果、截图、导出文件、审计行、录屏、恢复报告均可作为证据。  
时区一律 `Asia/Shanghai`。  
契约终稿（2026-10-27）：OpenAPI `docs/openapi.yaml` 为接口权威；UIUX 稳定路由为页面权威。  
占用 `source` 枚举：`teacher | experiment_request | open_course | legacy_migration`（禁止 `course`）。  
课程状态：`draft | published | signup_closed | completed | cancelled`。  
管理员路由一律 `/admin/*`；一体机活动页 `/kiosk/courses`；学生活动页 `/student/courses`。  
幂等键冲突（同 token 不同内容或跨接口）断言 **40913**，不是 400。  
用例总数 **81**（A3+B8+C8+D9+E8+F7+G12+H6+I10+J5+K5）。

列说明：`执行方式` = 自动化 / 人工 / 真机 / 隔离演练；`状态` = 文档已定义 / 待开发 / 待实测。

---

## AC-A 范围可追溯与 Backlog 菜单

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-A-01 | P0 | F-01…F-13 | 追溯表已发布 | 产品已列出全部 MVP 功能 | 对照 `docs/traceability.md` 逐行检查 | 每个 F-ID 均有 PRD 章节、路由、OpenAPI 路径、至少 1 条验收 ID | 追溯表打印件 + 本矩阵交叉勾选 | 人工 | 见追溯表 | 见追溯表 | 文档已定义 |
| AC-A-02 | P0 | B-01…B-07 | 三角色账号 | 系统已部署可登录 | 实验员/教师/学生分别打开正式菜单与路由表 | 菜单与路由中不出现「教师成果草稿」「协办意见」「通知群发」「完整封面工作流」「外校报名」「SSO/企微开关」；「MVP 已完成」清单不含 B-*；教师首页仅为 `/teacher/schedule`，禁止 `/teacher/home` | 三角色菜单截图 | 人工 | 无对应接口 | `/admin/home` `/teacher/schedule` `/student/home` | 待开发 |
| AC-A-03 | P0 | F-09/F-11/F-03 | 管理员账号 | 成果墙、导出、迁移为 MVP | 打开实验员左栏 | 可见成果管理、数据导出、迁移核对、开展次数；不可见 Backlog 入口 | 菜单截图 | 人工 | GET `/showcases` GET `/exports/{resource}` | `/admin/showcases` `/admin/export` `/admin/migration` | 待开发 |

---

## AC-B 房间主数据与迁移切换

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-B-01 | P0 | F-02 | 空库 + 管理员 | 准备两间显示名相同、room_code 不同的房间 | 分别 POST 创建；再 POST 第三条相同 room_code | 前两条成功；名称不能当唯一键；第三条 HTTP 409、业务码 **40915**，不插入第三行 | DB 查询 + 响应 code=40915 | 自动化 | POST `/labs` PATCH `/labs/{id}` | `/admin/labs` | 待开发 |
| AC-B-02 | P0 | F-02 | 实307 为 open + verified | 「理化生虚拟实验室」为 closed + pending_verification | 教师打开可约列表（GET `/labs?open_status=open&verification_status=verified`） | 列表不含未核验房间；不得出现两间可约的「虚拟实验室」；不得自动合并；响应字段为 open_status 与 verification_status，无 labs.status | 可约列表截图 + 响应 JSON | 人工 | GET `/labs` | `/teacher/reservations/new` | 待开发 |
| AC-B-03 | P0 | F-02 | 房间 verification_status=pending_verification，或缺 verified_by/verified_at | 管理员 PATCH `open_status=open` | 保存 | 拒绝；HTTP 400、业务码 **40001**；房间仍 closed / pending_verification | 表单错误 + 响应 code=40001 | 自动化 | PATCH `/labs/{id}` | `/admin/labs` | 待开发 |
| AC-B-04 | P0 | F-02 | 录播教室默认 closed | 教师选实验室 | 打开列表 | 录播不可选，除非管理员显式开放 | 列表截图 | 人工 | GET `/labs` | `/teacher/reservations/new` | 待开发 |
| AC-B-05 | P0 | F-03 | Excel 模板含 10 条历史课表（2 条同房间同时段冲突、1 条未知 room_code、1 条重复行） | 管理员导入模板 | 导入到 staging | 正式占用表仍为空；报告列出冲突 2 条、未知房间 1 条、重复 1 条 | 导入报告文件 | 人工+自动化 | POST `/migrations/batches` | `/admin/migration` | 待开发 |
| AC-B-06 | P0 | F-03 | staging 报告已生成 | 实验员对无冲突条目逐条核对并签字 | 点「核对通过」 | 系统记录核对人、核对时间；仅已核条目进入统一占用 | 审计日志行 | 人工 | POST `/migrations/batches/{id}/review`；审计 GET `/audit-logs` | `/admin/migration` | 待开发 |
| AC-B-07 | P0 | F-03 | 切换日公告已发布 | 迁移核对完成率 100% 且无未决冲突 | 执行切换 | 平台成为唯一登记入口；工作台提示「纸质/Excel/群接龙已停用」 | 切换操作审计 + 公告截图 | 人工 | PATCH 配置/feature-flags | `/admin/home` | 待开发 |
| AC-B-08 | P0 | F-03 | 迁移未完成 | 打开统计页或上线报告 | 查看「零双占」表述 | 不得宣称实际零双占；标注未决条目数 | 页面文案截图 | 人工 | GET `/stats/activity-counts` | `/admin/home` | 待开发 |

---

## AC-C 账号与权限

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-C-01 | P0 | F-01 | 导入文件含重复学号两行，库中已有同一工号 | 管理员导入 | POST 导入 | 重复行逐行失败，已有账号不被覆盖；成功行照常创建 | 导入结果表 | 自动化 | POST `/users/import` | `/admin/migration` | 待开发 |
| AC-C-02 | P0 | F-01 | 新生账号从未登录 | 用初始口令登录 | POST `/auth/login` | 必须改密后才能进首页；无自助注册入口 | 登录响应 + 改密页截图 | 自动化+人工 | POST `/auth/login` POST `/auth/change-password` | `/login` | 待开发 |
| AC-C-03 | P0 | F-01 | 教师有效 JWT | 管理员停用该账号 | 再用旧 JWT 调 GET `/auth/me` | 401，旧令牌失效 | HTTP 日志 | 自动化 | PATCH `/users/{id}` GET `/auth/me` | `/admin/migration` | 待开发 |
| AC-C-04 | P0 | F-01 | 教师有效 JWT | 管理员重置密码 | 再用旧 JWT | 401；下次登录强制改密 | HTTP 日志 | 自动化 | PATCH `/users/{id}` | `/admin/migration` | 待开发 |
| AC-C-05 | P0 | F-01 | 学生 A、学生 B 各有申请 | 学生 A 登录 | GET 学生 B 的 `/experiment-requests/{id}` 与报名详情 | 403 或 404，响应体不含 B 的数据 | 响应体 | 自动化 | GET `/experiment-requests/{id}` GET `/courses/{id}/enrollments` | `/student/requests` | 待开发 |
| AC-C-06 | P0 | F-01 | 教师账号 | 访问实验员审核接口 | POST `/reservations/{id}/approve` | 403，队列不变 | 响应码 | 自动化 | POST `/reservations/{id}/approve` | `/admin/reservations` | 待开发 |
| AC-C-07 | P0 | F-01 | 同一账号连续错误密码 | 达到限流阈值 | 再次登录 | 拒绝并提示稍后重试/锁定；有恢复途径说明 | 429 或锁定响应 | 自动化 | POST `/auth/login` | `/login` | 待开发 |
| AC-C-08 | P0 | F-01 | 教师张某 | 管理员代约并选择实际教师=张某 | 提交预约 | 预约归属张某；审计含代约人、时间、对象 | 审计 GET `/audit-logs` | 自动化 | POST `/reservations` | `/admin/reservations` | 待开发 |

---

## AC-D 预约全生命周期与原子性

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-D-01 | P0 | F-05 | 教师待审预约 | 教师撤回 | DELETE 或撤回接口 | 状态 cancelled，占位释放，可约网格恢复可约 | DB status + 网格 | 自动化 | DELETE `/reservations/{id}` | `/teacher/reservations` | 待开发 |
| AC-D-02 | P0 | F-05 | 已通过预约且节次未开始 | 教师申请取消，实验员确认 | 取消流程完成 | 状态 cancelled，占位释放，双方站内信，审计留痕 | 通知 + 审计 | 人工+自动化 | DELETE `/reservations/{id}`（pending 教师撤回；approved 仅 admin+审计原因） | `/teacher/reservations` `/admin/reservations` | 待开发 |
| AC-D-03 | P0 | F-05 | pending 且节次已开始 | 定时任务扫描 | 运行完成标记任务 | 状态 expired，不占位，通知教师与实验员 | 任务日志 | 自动化 | 内部任务；列表 GET `/reservations` | `/admin/home` | 待开发 |
| AC-D-04 | P0 | F-05 | approved 且节次已结束 | 定时任务或实验员标记完成 | 标记 | 状态 completed，计入开展次数（按活动/group 计 1 次） | 统计明细 | 自动化 | GET `/stats/activity-counts` | `/admin/home` | 待开发 |
| AC-D-05 | P0 | F-05 | 待审单 | 实验员驳回且不选类型/不填原因 | 提交驳回 | 拒绝提交 | 表单校验 | 自动化 | POST `/reservations/{id}/reject` | `/admin/reservations` | 待开发 |
| AC-D-06 | P0 | F-05 | 待审单 | 分别以时间冲突、安全、不可行驳回 | 提交 | 学生/教师端展示对应类型，不统一写成「冲突驳回」 | 详情页截图 | 人工 | POST reject | `/teacher/schedule` `/student/home` | 待开发 |
| AC-D-07 | P0 | F-04/F-05 | 一次提交 2 房间，第 2 房间已占用 | 教师提交多房间预约 | POST | 整笔失败，两房间均无新占位，错误列出冲突房间与节次 | DB 计数 + 40909 | 自动化 | POST `/reservations` | `/teacher/reservations/new` | 待开发 |
| AC-D-08 | P0 | F-04/F-05 | 连续 2 节次均空闲 | 一次提交两节 | POST | 两节同时成功或同时失败 | DB 两行同 group_id | 自动化 | POST `/reservations` | `/teacher/reservations/new` | 待开发 |
| AC-D-09 | P0 | F-05 | completed 记录 | 教师尝试撤回 | 操作 | 40912 当前状态不允许 | 响应码 | 自动化 | DELETE `/reservations/{id}` | `/teacher/reservations` | 待开发 |

---

## AC-E 跨业务冲突与相邻节次

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-E-01 | P0 | F-04 | 教师预约 pending 占用实103 周三第5节 | 另一教师提交同房间同节 | POST | 40909，指出占用方，不产生第二条 | 响应 + DB | 自动化 | POST `/reservations` | `/teacher/reservations/new` | 待开发 |
| AC-E-02 | P0 | F-04 | 学生申请 pending 占位同房间同节 | 教师提交同房间同节 | POST | 失败 | 响应 | 自动化 | POST `/reservations` POST `/experiment-requests` | 同上 | 待开发 |
| AC-E-03 | P0 | F-04 | 开放课 published 且 approved 占用 | 教师或学生申请同房间重叠时段 | POST | 失败 | 响应 | 自动化 | POST `/courses/{id}/publish` + 预约 | `/admin/courses` | 待开发 |
| AC-E-04 | P0 | F-04 | 教师 approved 占用 | 管理员发布开放课到同房间重叠节次 | 发布 | 发布失败，课程仍 draft，无占用 | 课程状态 + 占用表 | 自动化 | POST `/courses/{id}/publish` | `/admin/courses` | 待开发 |
| AC-E-05 | P0 | F-04 | 学生申请 pending | 管理员发布开放课重叠 | 发布 | 失败 | 同上 | 自动化 | 同上 | `/admin/courses` | 待开发 |
| AC-E-06 | P0 | F-04 | 第5节 `[end=T)` 已占用 | 预约第6节 `start=T` | POST | 成功（首尾相接不冲突） | DB | 自动化 | POST `/reservations` | `/teacher/reservations/new` | 待开发 |
| AC-E-07 | P0 | F-07 | 课程 draft | 发布成功 | 发布 | 同事务创建 source=open_course 的 approved 占用 | 占用行 | 自动化 | POST `/courses/{id}/publish` | `/admin/courses` | 待开发 |
| AC-E-08 | P0 | F-07 | 已发布课程 | 修改房间或开课时间与他课冲突 | PATCH | 整笔不生效，原占用保持 | 前后快照 | 自动化 | PATCH `/courses/{id}` | `/admin/courses` | 待开发 |

---

## AC-F 审核 SLA

前置：假期表可配置；`addWorkdays(from, 2, holidays)`；截止为第 2 个工作日 23:59:59。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-F-01 | P0 | F-06 | 无假期 | 周五 16:00 提交申请 | 计算 due_at | 下周二 23:59:59（跳过六日） | due_at 字段 | 自动化（冻结时钟） | POST `/experiment-requests` | `/student/requests` | 待开发 |
| AC-F-02 | P0 | F-06 | 无假期 | 周六 10:00 提交 | 计算 due_at | 从下一起算两个工作日，截止下周二 23:59:59 | due_at | 自动化 | 同上 | 同上 | 待开发 |
| AC-F-03 | P0 | F-06 | 假期表含下周一 | 周五提交 | 计算 | 周一不计入，顺延 | due_at | 自动化 | GET/POST `/holidays` | `/admin/labs` 假期 | 待开发 |
| AC-F-04 | P0 | F-06 | 无假期 | 工作日 22:00（非工作时间）提交 | 计算 | 提交当天不计入，仍按两个完整工作日起算到第 2 个工作日 23:59:59 | due_at | 自动化 | POST `/experiment-requests` | `/student/requests` | 待开发 |
| AC-F-05 | P0 | F-06 | 申请已过 due_at 仍 pending | SLA 扫描任务跑第一次 | 扫描 | sla_overdue=true；实验员超期列表出现；站内信 1 条 | 通知表 count=1 | 自动化 | GET `/notifications` GET 申请列表 | `/admin/home` | 待开发 |
| AC-F-06 | P0 | F-06 | 已发过逾期通知 | 重启服务并再次扫描 | 补算 | 仍只 1 条逾期通知；超期标记不丢失；申请不自动通过 | 通知 count 与状态 | 自动化 | 内部任务 | `/admin/home` | 待开发 |
| AC-F-07 | P0 | F-06 | 刚好 due_at=当天 23:59:59 | 23:59:59 前审核 | 通过或驳回 | 不算逾期；23:59:59 之后未审才标逾期 | 时间冻结用例 | 自动化 | POST approve/reject | `/admin/requests` | 待开发 |

---

## AC-G 报名 24h、候补、容量、幂等

取消条件（已对齐）：`now() + 24h <= course.starts_at`，恰好 24 小时允许。OpenAPI DELETE enrollment 注释与此一致。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-G-01 | P0 | F-07 | 课程 starts_at = T，现在 = T-24h | 学生取消 enrolled | DELETE enrollment | 允许；名额-1；若有候补则转正并站内信 | 状态+通知 | 自动化（时钟） | DELETE `/courses/{id}/enrollments/{enrollment_id}` | `/student/courses` `/kiosk/courses` | 待开发 |
| AC-G-02 | P0 | F-07 | 现在 = T-24h+1s | 学生取消 | DELETE | 拒绝，提示联系实验员 | 40912 | 自动化 | 同上 | 同上 | 待开发 |
| AC-G-03 | P0 | F-07 | 学生 waitlisted | 在允许窗口取消候补 | DELETE | 候补释放，全课候补位空出 | DB | 自动化 | 同上 | `/student/courses` | 待开发 |
| AC-G-04 | P0 | F-07 | 学生已 cancelled，课程仍在报名窗口且未结束 | 再次报名 | POST enroll | 成功，不被历史取消阻断 | 新 enrollment | 自动化 | POST `/courses/{id}/enrollments` | `/student/courses` | 待开发 |
| AC-G-05 | P0 | F-07 | enrolled=20, capacity=20 | 管理员改容量为 19 | PATCH | 拒绝，业务码 40912 | 40912 | 自动化 | PATCH `/courses/{id}` | `/admin/courses` | 待开发 |
| AC-G-06 | P0 | F-07 | enrolled=20, capacity=20 | 改容量为 20 后第三人报名 | POST | 只能候补或满员拒绝，不得 enrolled=21 | DB | 自动化 | POST enroll | `/student/courses` | 待开发 |
| AC-G-07 | P0 | F-07 | 已有 waitlisted 1 人 | 降低容量到 enrolled | PATCH 成功（容量≥enrolled） | waitlist 不自动清退；出现空位才递补；清退须管理员逐条+通知+审计 | DB+审计 | 人工+自动化 | PATCH `/courses/{id}` | `/admin/courses` | 待开发 |
| AC-G-08 | P0 | F-04 | 同一用户同一接口同一 client_token | 首次报名成功后模拟超时再重试相同内容 | 第二次 POST | 复用首次结果，不产生第二条 | 响应 id 相同 | 自动化 | POST enroll 必带 client_token | `/student/courses` | 待开发 |
| AC-G-09 | P0 | F-04 | 同一 token 不同课或不同内容 | POST | 拒绝，业务码 40913 | 40913 | 自动化 | 同上 | 同上 | 待开发 |
| AC-G-10 | P0 | F-04 | 预约接口拿到的 token | 用于报名接口 | POST | 拒绝（token 不得跨接口），业务码 40913 | 40913 | 自动化 | POST `/reservations` vs enroll | 跨页 | 待开发 |
| AC-G-11 | P0 | F-07 | 容量 20 已报 19 | 两人同时报名 | 并发 | 恰好 20 enrolled，第三人候补或满员；无 21 | DB | 自动化 | POST enroll | `/student/courses` | 待开发 |
| AC-G-12 | P0 | F-07 | 报名窗口未开或已关 | 学生报名 | POST | 拒绝 | 40912 | 自动化 | 字段 signup_* | `/student/courses` | 待开发 |

---

## AC-H 一体机真机（待执行验收）

本组全部为 **待实测**。前置：教室一体机 1920×1080 触屏、Chrome 内核、校园网；设备未就位则整组延期并记录，不阻塞 PC/手机上线，但不得勾「真机已通过」。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-H-01 | P0 | F-12 | 已登录一体机，活动列表曾加载成功 | 拔网线或关 Wi-Fi | 打开已打开过的活动页 / 点报名 | 只读可见已缓存内容；报名提交明确失败「当前无法连接」，**不排队写入本地成功** | 录屏 | 真机 | POST enroll 应失败 | `/kiosk/courses` | 待实测 |
| AC-H-02 | P0 | F-12 | 一体机断外网（仅内网或完全离线） | 打开登录页与活动页 | 用开发者工具看网络 | 无外网字体/图标/CDN 请求 | HAR 或录屏 | 真机 | 静态资源 | `/kiosk/login` `/kiosk/courses` | 待实测 |
| AC-H-03 | P0 | F-12 | 学生甲登录并查看报名 | 无操作满 15 分钟自动退出 | 按浏览器返回键、前进键、从历史打开 | 回到学号登录页；看不到甲的姓名、报名、申请 | 录屏 | 真机 | JWT 失效 | `/kiosk/login` | 待实测 |
| AC-H-04 | P1 | F-12 | 真机 | 测量主按钮、底栏项 | 触控 | 主操作热区 ≥72×72，次操作 ≥56×56，间距 ≥16px，距屏幕边缘 ≥24px | 量尺照片 | 真机 | — | `/kiosk/courses` | 待实测 |
| AC-H-05 | P1 | F-12 | 真机强光/投影 | 查看正文与状态徽章 | 目视+对比度工具 | 正文对比度达标；状态为色+中文标签 | 截图+对比度读数 | 真机 | — | `/kiosk/courses` | 待实测 |
| AC-H-06 | P0 | F-12 | 真机 | 报名 | 须知滚到底才亮按钮，二次确认后才提交 | 录屏 | 真机 | POST enroll | `/kiosk/courses` | 待实测 |

---

## AC-I 成果、未成年人、统计去重

公开范围枚举：`school_only`（仅本校登录用户可见，默认）；`campus_network_readonly`（校园网只读，开放日可开）；互联网公开默认关闭且本期不做入口。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-I-01 | P0 | F-09 | 成果 visibility=school_only | 未登录或外网访问 | GET 公开列表 | 不返回正文；登录本校账号可见 | 响应 | 自动化 | GET `/showcases` | `/student/showcases` | 待开发 |
| AC-I-02 | P0 | F-09 | 管理员设 campus_network_readonly | 校园网未登录访问 | GET | 只读可见已发布；校外 IP 不可见（按部署网段策略） | 双网络请求对比 | 人工+自动化 | GET `/showcases` | 公开只读页 | 待开发 |
| AC-I-03 | P0 | F-09 | 含学生姓名/照片/作品，无授权或脱敏核验记录 | 公开发布 | POST publish | 阻断或强制补录核验人/时间/方式；无核验不得公开 | 400 + 表单 | 自动化 | POST `/showcases/{id}/publish` | `/admin/showcases` | 待开发 |
| AC-I-04 | P0 | F-09 | 已发布成果 | 管理员下架并填原因 | 下架 | 公开页 404/不可见；审计含操作人、时间、原因 | 审计 | 自动化 | POST `/showcases/{id}/unpublish` | `/admin/showcases` | 待开发 |
| AC-I-05 | P0 | F-09 | 上传 `.exe`、双扩展名、含宏文档、超大小 | 上传 | POST | 拒绝，不产生半成品发布 | 错误码 | 自动化 | POST `/uploads` | `/admin/showcases` | 待开发 |
| AC-I-06 | P0 | F-10 | 同一开放课一次开课占用 2 房间 × 2 节次（多行 reservation） | 课程标记 completed | 查看开展次数 | **只 +1**，不以 reservation 行数 +4 | 统计明细含 group/course id | 自动化 | GET `/stats/activity-counts` | `/admin/home` | 待开发 |
| AC-I-07 | P0 | F-10 | 同一教师预约 group 跨 2 节 | 标记完成 | 统计 | 只 +1 | 明细 | 自动化 | 同上 | `/admin/home` | 待开发 |
| AC-I-08 | P0 | F-10 | 自动值=12 | 管理员校正为 15 | 提交 | 必须填原因；审计含原值 12、新值 15、原因、操作人、时间；自动值仍可追溯 | 审计行 | 自动化 | POST `/stats/activity-counts/corrections`；审计 GET `/audit-logs` | `/admin/home` | 待开发 |
| AC-I-09 | P0 | F-10 | cancelled/rejected/expired 记录 | 统计 | 查看 | 不计入开展次数 | 明细排除 | 自动化 | GET `/stats/activity-counts` | `/admin/home` | 待开发 |
| AC-I-10 | P0 | F-09 | 赛事锚点缺原文 | 发布「全国总冠军」等待核验条目 | 保存 | 必须标证据等级待核验或拒绝发布；不补猜年份 | 表单 | 人工 | POST `/showcases` | `/admin/showcases` | 待开发 |

---

## AC-J 数据上线、恢复、性能、定时任务（待执行验收）

本组恢复演练、性能压测为 **待执行验收**，文档完成 ≠ 系统通过。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-J-01 | P0 | F-11 | 报名名单含学号前导零、单元格文本以 `=` `+` `-` `@` 开头 | 管理员导出报名 | GET 导出 | 文件可用 Excel/WPS 打开；上述文本不执行公式；学号不失前导零 | 导出文件 + 打开截图 | 人工 | GET `/exports/{resource}` | `/admin/export` | 待开发 |
| AC-J-02 | P1 | F-11 | 连续触发导出 | 超过限流 | GET | 42901 | 响应 | 自动化 | GET `/exports/{resource}` | `/admin/export` | 待开发 |
| AC-J-03 | P0 | F-13 | 隔离环境；生产备份副本（脱敏） | 上线前恢复演练 | 恢复数据库 + 上传附件到空实例 | 抽样 20 条预约/申请/报名/成果附件可打开；记录 RPO/RTO；本条在演练完成前状态保持待实测 | 恢复报告 | 隔离演练 | — | — | 待实测 |
| AC-J-04 | P0 | F-13 | 数据集：≥13 房间、≥500 用户、≥2000 占用、≥200 课程报名 | 校园内网；并发：审核列表 20 用户、报名高峰 50 并发 | 压测 10 分钟 | 首屏 <3s；API p95 <500ms（不含导出）；报名无超员；冲突无双占 | 压测报告（数据量/并发/网络必须写明） | 隔离演练 | 核心 GET/POST | `/admin/home` `/student/courses` | 待实测 |
| AC-J-05 | P0 | F-13 | 人为让 SLA 扫描或完成标记任务失败 | 观察日志 | 失败 | 有错误日志与告警（邮件/工作台条/日志采集任一落地）；重启后可补算且逾期通知不重复 | 日志+告警截图 | 隔离演练 | 内部任务 | `/admin/home` | 待实测 |

---

## AC-K 真实 UAT 与 30 秒目标（待执行验收）

未找真实实验员/教师/学生实测前，**不得把 30 秒写成已通过**。测量细则与 PRD 附录 A 一致。

| 验收ID | 优先级 | 需求/功能ID | 前置数据 | Given | When | Then | 证据 | 执行方式 | OpenAPI | 页面路由 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AC-K-01 | P0 | F-05/F-08 | ≥1 名真实实验员；≥5 条真实待审（字段完整、无冲突） | 校园内网 PC | 从点击该行「打开详情」起表，到点击「通过」或填完必填原因后点击「驳回」且列表出现新状态止（含阅读与填因，不含离开座位） | 中位时 ≤30s；30s 内完成比例 ≥90%；复杂单单独记录不进分母 | 计时表 + 录屏 | 人工 UAT | POST approve/reject | `/admin/home` `/admin/reservations` | 待实测 |
| AC-K-02 | P0 | F-06 | 同上，样本改为学生申请 ≥5 条 | 同网络 | 计时口径同 AC-K-01 | 中位时与通过率分别出报告，不与教师预约单混算 | 计时表 | 人工 UAT | POST experiment-requests approve/reject | `/admin/requests` | 待实测 |
| AC-K-03 | P0 | F-05 | ≥5 名真实教师；每人 1 次「单房间单节次」常规预约 | 校园内网 | 从点击「新建预约」起，到提交成功且详情页可见 pending/已提交止（含选房选节填班级，不含多房间） | 中位时另报；30s 内完成比例 ≥80% 为挑战指标，未达标记改进项而非隐瞒 | 计时表 | 人工 UAT | POST `/reservations` | `/teacher/reservations/new` | 待实测 |
| AC-K-04 | P0 | F-07/F-12 | ≥3 名真实学生 | 手机完成申请+报名；有一体机则加一条真机报名 | 走完须知与二次确认 | 本人可见结果；不可见他人数据 | UAT 签到表 | 人工 UAT | POST requests/enroll | `/student/home` `/kiosk/courses` | 待实测 |
| AC-K-05 | P0 | F-01…F-13 | 三角色清单 | 实验员：审 1 预约+1 申请、发 1 课、导 1 次用户、发 1 成果（含授权核验）；教师：约 1 次课并看驳回类型；学生：申请+报名+取消（窗口内） | 逐项 | 阻塞缺陷=0 方可宣布 UAT 通过；30 秒指标未测不算 UAT 通过的效率项 | UAT 报告 | 人工 UAT | 各核心接口 | 三角色首页 | 待实测 |

---

## 统计

- 用例总数：AC-A 3 + AC-B 8 + AC-C 8 + AC-D 9 + AC-E 8 + AC-F 7 + AC-G 12 + AC-H 6 + AC-I 10 + AC-J 5 + AC-K 5 = **81**
- 其中待实测/隔离演练：AC-H 全部、AC-J-03/04/05、AC-K 全部
- 文档完成不代表上述待实测项已通过
