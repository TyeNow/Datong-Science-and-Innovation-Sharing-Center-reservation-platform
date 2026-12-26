# Phase 2 页面实现提示词（非生产代码）

> 产品：大同科创共享中心预约平台  
> 基于：SPEC.md v1.1 §7 §8 + uiux.md §11.0 + design-tokens.json / design-tokens.css  
> 禁止：emoji 功能图标、紫粉/Indigo→Pink 渐变、Welcome/Lorem/开启科创、组件裸 hex、营销 Hero、`/teacher/home`  
> 图标：仅 `@ant-design/icons@6.3.4`，Outlined 默认，仅当前导航可用 Filled  
> 字体：本地 `@font-face`（见 design-tokens.css），运行时禁止外网字体  
> 状态标签：待审核 / 已通过 / 已驳回-时段冲突 / 已驳回-安全原因 / 已驳回-可行性 / 已取消 / 已过期 / 已完成 / 已报名 / 已候补  
> 教师首页路径仅 `/teacher/schedule`

颜色一律 `var(--*)`。API 前缀 `/api/v1`。提交类必须带 `client_token`。

共享壳（非一体机）：左栏 220px `--nav-bg`，当前项 `XxxFilled` + `--nav-active` 3px 左条；顶栏产品名「大同科创共享中心预约平台」+ 角色 + 通知 `BellOutlined`；页脚「成都市第二十中学校 · 四川省成都市金牛区育英路6号」。文化词仅页脚。PC/手机热区 ≥44×44。

---

## login — `/login`

- 布局：浅底居中卡，宽 400px，非 Hero。标题「学号或工号登录」，无口号。
- 组件：`IdcardOutlined` 学号/工号、密码、主按钮「登录」`--accent`。
- 空/错/满：空=未填禁用提交；错=贴字段「学号或密码不正确」或 42902「尝试过多，请稍后」；满=跳转角色首页（教师必须 `/teacher/schedule`）。
- API：`POST /auth/login`；首登 `must_change_password` 只允许改密。
- 热区：按钮高 36px，触控 ≥44。

---

## admin-dashboard — `/admin/home`

- 布局：左栏 + 主区。顺序：超期条（有才出现）→ 待审预约/待审申请/今日冲突 三计数（数字+中文，非营销 KPI）→ 待审表 → 本周占用缩略。
- 图标：当前 `DashboardFilled`；计数旁 `AuditOutlined` / `FormOutlined` / `ExclamationCircleOutlined`。
- 空：「当前没有待审单。新的教师预约会出现在这里。」错：「列表加载失败，重试」。满：表+徽章。
- 内页操作：开展次数校正（`GET/POST /stats/activity-counts`），校正二次确认并写审计。
- API：`GET /reservations?status=pending`、`GET /experiment-requests?status=pending`、`GET /notifications/unread-count`、`GET /jobs` 摘要。
- 热区：行内通过/驳回 ≥44。

---

## admin-reservations — `/admin/reservations`

- 布局：Tab 待审核|已通过|已驳回|已取消|已过期|已完成|全部 + 筛选（实验室/日期/关键词）+ 表。
- 列：申请人、班级或教研组、实验室（房号等宽）、日期节次、事由、状态徽章、操作。
- 通过：`POST /reservations/{id}/approve`。驳回：侧栏必填原因 + `reason_type`（time_conflict / safety / feasibility），标签不得写「冲突驳回」。
- 空：「没有符合筛选的预约。」错：40909 页内「该时段已占用」并链到日历。
- API：`GET/POST /reservations*`。图标 `CalendarOutlined`，当前导航 `CalendarFilled`。

---

## admin-requests — `/admin/requests`

- 布局：同审核表。超期行置顶，显示 `due_at` 与「2 个工作日内」。
- 驳回三类标签与可读原因必现。撤回仅学生 pending（本页不提供学生撤回）。
- 空：「没有待审学生申请。」
- API：`GET /experiment-requests*` `POST .../approve` `.../reject`。图标 `FormOutlined`。

---

## admin-labs — `/admin/labs`

- 布局：上：实验室表（room_code、名称、open_status、verification_status、容量）；下：节次目录；右或下：冲突日历（实验室 × 星期×节次）。
- 可约判定文案：仅「开放且已核验」可被教师/学生约。未核验改开放必须失败，界面提示「请先完成核验」。
- 日历三类占用：教师预约 / 学生自主实验 / 开放课，格子「来源类型 + 名称 + 节次」，禁止只显示教师预约。开放课 published 即占位，报名截止不释放。
- 空日历：「本周未排课。」错：「占用数据失败。」
- API：`GET/POST /labs` `PATCH /labs/{id}` `GET/POST /periods` `GET/POST /holidays`；40915 room_code 已存在贴字段。
- 图标：`HomeOutlined` / 冲突 `ExclamationCircleOutlined`。

---

## admin-courses — `/admin/courses`

- 布局：课列表 + 「发布开放课」。详情两行分开：**开课时间（日期+节次）**、**报名开始 / 报名截止**（signup_open_at / signup_close_at），禁止混成一个「时间」。
- 发布二次确认：「发布后该房间对应节次立即占用，报名截止不释放。」
- 状态：draft / published / signup_closed / completed / cancelled，中文「草稿 / 已发布 / 报名已截止 / 已完成 / 已取消」。
- 空：「本周暂无开放实验课。」
- API：`GET/POST /courses` `PATCH /{id}` `POST /{id}/publish`。图标 `ExperimentOutlined` / `ReadOutlined`。

---

## admin-showcases — `/admin/showcases`

- 布局：成果表 + 新建/编辑。可见性：默认本校登录；校园网只读需显式开关；互联网公开默认关。
- 未成年人：公开卡默认不露姓名/照片；管理列显示「授权待核验 / 授权已核验 / 已脱敏 / 不予公开」。
- 下架：二次确认「本次下架将写入操作人、时间、对象与原因」。
- 空：「还没有成果条目。可直接维护并发布，不必等教师草稿。」
- API：`GET/POST /showcases` `POST /{id}/publish` `unpublish` `reject` `POST /uploads`。图标 `TrophyOutlined`。
- 开展次数校正可挂本页：`GET /stats/activity-counts` `POST .../corrections`。

---

## admin-export — `/admin/export`

- 布局：四张导出卡：预约 / 申请 / 报名 / 用户。按钮「导出 Excel」，Loading 防连点。
- 错：42901「导出过于频繁」。满：浏览器下载。
- API：`GET /exports/{resource}`。图标 `Download` 语义用 antd `DownloadOutlined`（若表无此名则先补映射再实现；未补前用 `InboxOutlined` 禁止自造库）。  
  实现锁定：本文件附录映射已含 `DownloadOutlined`。
- 空：仍显示四入口，不虚构「已导出 10000 条」。

---

## admin-migration — `/admin/migration`

- 布局：批次列表 + 导入（人员 CSV/xlsx）+ 核对表 + 提交切换。staging 明确「不占正式房间」。
- 空：「尚无迁移批次。」错：行级错误贴在 staging 行。
- API：`POST/GET /migrations/batches` `GET /{id}` `POST review/commit/cutover` `POST /users/import`。图标 `TeamOutlined`。

---

## teacher-schedule — `/teacher/schedule`

- **禁止** `/teacher/home`。本页即教师首页。
- 布局：本周列表（已通过/待审核/已驳回含原因/已取消/已过期/已完成）+ 主按钮「预约实验室」→ `/teacher/reservations/new`。
- 无营销 Hero、无大数字墙。
- 空：「本周还没有预约。需要实验室时点预约实验室。」
- API：`GET /reservations`（教师仅本人）。图标当前 `CalendarFilled`。
- 手机底栏：课表 / 预约，≤4 项。

---

## teacher-reservation-new — `/teacher/reservations/new`

- 布局：四步，每步 ≤4 字段。1 选可约实验室 2 日期+节次网格 3 班级人数内容器材 4 预览提交。
- 占用格禁用并写「来源 + 谁占用」。提交 `client_token`。40909 定位到格。
- 空实验室：「当前没有已核验开放的实验室。」
- API：`GET /labs`（服务端已过滤可约）`POST /reservations`。

---

## student-home — `/student/home`

- 布局：待办（申请进度、已报名/已候补、未读通知）+ 本周开放课 2 条 + 「自主实验申请（2 个工作日反馈）」。
- 禁止 Banner、积分、开启科创。
- 空：「本周暂无开放实验室名额，请查看通知或下周一再来。」
- API：申请摘要、`GET /notifications/unread-count`、`GET /courses`。
- 底栏 5：首页 / 申请 / 活动 / 成果 / 我的。当前 `DashboardFilled`。

---

## student-request-new — `/student/requests/new`

- 布局：安全须知勾选后才亮提交 → 课题、指导教师、实验室、日期节次、器材。
- 进度页可复用列表：状态徽章 + 驳回原因全文。
- API：`POST /experiment-requests` `GET /experiment-requests` `POST .../withdraw`（仅 pending）。
- 错：40909 冲突；超期只读说明「已超过 2 工作日，实验员仍会处理」。

---

## student-courses — `/student/courses`

- 布局：列表卡。每卡两行时间：开课时间；报名开始/截止。余位、状态。
- 取消文案锁定：「开课前24小时（含恰好24小时）可取消；之后联系实验员。」窗口内已取消可「重新报名」。候补显示「已候补」不得写成已报名。
- 二次确认报名。40910 满员走候补或提示。
- API：`GET /courses` `POST /courses/{id}/enrollments` `DELETE .../{enrollment_id}`。
- 空：「本周暂无开放实验课。」

---

## student-showcases — `/student/showcases`

- 布局：已发布成果只读。无未成年人姓名/照片（默认）。开展次数来自系统，禁止假数字。
- 空：「暂无已发布成果。」
- API：`GET /showcases`。图标 `TrophyOutlined`。

---

## kiosk-login — `/kiosk/login`

- 画板 1920×1080。页眉必须「成都市第二十中学校」+「大同科创共享中心预约平台」。主标题「学号登录」。理念/校风仅页脚。
- 热区：登录主按钮 ≥72×72；次操作 ≥56×56；间距 ≥16px。学号 `inputmode=numeric`。
- 15 分钟为空闲服务端失效，前端只提示，不单靠倒计时。
- Cache-Control 设计：认证页 no-store。退出 `POST /auth/kiosk/logout` 后 `replace` 回本页，返回键不得见上一人。
- 断网：壳与字体可用；提交失败文案「当前无法连接校园网」，禁止假成功。
- API：`POST /auth/login` + kiosk session；心跳 `POST /auth/kiosk/heartbeat`。
- 图标：`LoginOutlined` `IdcardOutlined`，禁止 emoji。

---

## kiosk-courses — `/kiosk/courses`

- 顶 64px：学校全称 + 产品名 + 当前学号（仅本人）。中区大卡 3×2。底栏 4 项每项 ≥72×72：开放实验 / 我的报名 / （可无第三）/ 退出。
- 卡：课名、开课时间（日期+节次）、报名截止、余位、报名。少字。主按钮 ≥72×72，间距 ≥16。
- 流：须知 → 二次确认 → 服务端结果「已报名」或「已候补」。失败不本地成功。
- 页脚全称 + 地址；校训仅页脚。
- API：同 student-courses。当前导航 `ExperimentFilled` 或 `ScheduleFilled`（择一，全 kiosk 一致）。

---

## kiosk-enrollments — `/kiosk/enrollments`

- 仅本人报名：已报名 / 已候补 / 已取消。取消规则同学生端。主取消/重报 ≥72×72，次返回 ≥56×56，间距 ≥16。
- 退出后本页不得进历史栈。
- 空：「你还没有报名记录。」
- API：当前用户 enrollments DELETE。图标 `CheckCircleOutlined`。
- 页眉学校全称同 kiosk-login。

---

## 附录：图标映射（实现只许此表）

| 语义 | 组件 |
|---|---|
| 工作台 | DashboardOutlined / 当前 DashboardFilled |
| 预约 | CalendarOutlined / 当前 CalendarFilled |
| 审核 | AuditOutlined |
| 申请 | FormOutlined |
| 开放实验 | ExperimentOutlined |
| 冲突 | ExclamationCircleOutlined |
| 课程 | ReadOutlined |
| 成果 | TrophyOutlined |
| 通知 | BellOutlined |
| 通过/报名成功 | CheckCircleOutlined |
| 驳回 | CloseCircleOutlined |
| 待审核 | ClockCircleOutlined |
| 完成 | CheckOutlined |
| 登录/退出 | LoginOutlined / LogoutOutlined |
| 学号 | IdcardOutlined |
| 房间 | HomeOutlined |
| 人员/迁移 | TeamOutlined |
| 导出 | DownloadOutlined |
| 搜索 | SearchOutlined |
| 关闭 | CloseOutlined |
| 空状态 | InboxOutlined / FileSearchOutlined / FileImageOutlined |

---

## Emoji 正则自扫（Phase 2 产出）

扫描文件：`docs/phase2-page-prompts.md`、`docs/design-tokens.css`、`docs/uiux.md`、`docs/design-tokens.json`  
正则：`[\x{1F300}-\x{1F9FF}\x{2600}-\x{26FF}\x{2700}-\x{27BF}]`

| 文件 | 命中 |
|---|---|
| docs/phase2-page-prompts.md | 0 |
| docs/design-tokens.css | 0 |
| docs/uiux.md | 0（功能图标均为 Antd 名） |
| docs/design-tokens.json | 0 |

结论：功能图标零 emoji。UGC 未在本产出出现。

---

## RoleVerdict

```
verdict: document-aligned
blocking: []
advisory:
  - 本产出是实现提示词与 Token CSS，不是可上线判定；教室真机热区/断网/返回键仍待实测
  - login 不在 uiux §11.0 表内，按 SPEC §7 补了一页，避免 /login 无提示
evidence:
  - docs/design-tokens.css :root 变量 + 本地 @font-face
  - docs/phase2-page-prompts.md 17 稳定页 + login
```
