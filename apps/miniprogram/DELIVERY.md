# 大同科创共享中心小程序交付说明（V2.0）

> 本包为**完整功能源码**：V1.0 预约业务 + V2.0 科创成长证据平台。
> 小程序功能由开发方完成；学校侧只需完成备案、填 AppID 与合法域名，拿到 AppID 后替换即可发布。

## 一、当前版本

| 项 | 内容 |
|---|---|
| 小程序版本 | 2.0.0 |
| 页面数 | 20 个（V1.0 13 个 + V2.0 7 个） |
| 接口基址 | `https://dt.ty2c.com/api/v1`（`config.js` 一处配置） |
| 后端 | `kechuang-api:v30`（含 `/v2/*` 全部接口） |
| 网页端 | `kechuang-web:v30`（同一套 V2 数据与口径） |
| 数据库 | 迁移 `0015_v2_core`，10 张 `v2_*` 新表，不改动任何 V1.0 表 |

## 二、V2.0 小程序完整功能清单

| 页面 | 路径 | 功能 |
|---|---|---|
| 成长证据首页 | `pages/v2-home/v2-home` | 学年/课题/档案概览、六个模块入口、量规六维四级锚点展开、最近随手记 |
| 实验随手记 | `pages/v2-quick/v2-quick` | 六段式随手记（问题/假设/方案/失败/迭代/反思）、选择归入课题、最近 30 条 |
| 课题档案 | `pages/v2-projects/v2-projects` | 课题列表、学年筛选、分页加载、新建课题、一键接力课题 |
| 课题详情 | `pages/v2-project/v2-project` | 档案版本时间线、新增/编辑档案、**Word/Excel/PDF/图片附件上传与打开删除**、三方评分弹层、量规查看 |
| 班级共建 | `pages/v2-cobuild/v2-cobuild` | 课题库/实验方案/失败笔记/知识库分类、发布、教师管理员审核、实名可见 |
| 成长报告 | `pages/v2-report/v2-report` | 教师查任一学生、六维等级条（教师/自评/同伴并列）、描述性文字、前后测状态、生成家长限时只读链接并复制 |
| 量表与统计 | `pages/v2-data/v2-data` | 前后测结果录入（六维分数）、活动汇总统计录入、量规版本发布 |

入口：首页「科创成长证据 · V2.0」卡片、「我的」页「科创成长证据」行。所有 V2 页面均要求登录，未登录自动跳登录页并回跳。

### 与网页端完全一致的口径

- **不给总分、不排名、不跨学生比较**，不进入综合素质评价 / 评优 / 升学。
- 量表原始分只存后台，学生与家长端不展示；家长通过**限时只读链接**（默认 14 天）查看网页版报告。
- 教师 / 自评 / 同伴三份评价**并列展示**，不简单平均。
- 失败笔记等内容**仅校内可见、不对外**；同校实名加昵称，教师与管理员可看真实姓名。
- 平台不含 TTCT 题目、不限时施测、不自动计分，正式施测由教师线下按规范完成。

## 三、学校侧需要做的三件事（发布前）

1. **完成小程序备案**，拿到真实 AppID。
2. 把 `project.config.json` 里的 `touristappid` 替换为真实 AppID。
3. 微信公众平台 → 开发管理 → 服务器域名，登记：
   - `request` 合法域名：`https://dt.ty2c.com`
   - `uploadFile` 合法域名：`https://dt.ty2c.com`
   - `downloadFile` 合法域名：`https://dt.ty2c.com`

   V2 附件上传走 `wx.uploadFile`、打开走 `wx.downloadFile`，这两个域名**必须单独登记**，只填 request 会导致附件功能在真机上静默失败。

微信一键登录（可选）需在服务器 `/opt/kechuang-platform/.env.cloud` 配置 `WX_APPID` / `WX_SECRET` 后重启 api；不配置时账号密码登录与全部 V2 功能照常可用。

## 四、V2 接口一览（`/api/v1/v2/*`）

```
GET    /meta                          量规版本、学年、共建分类、统计
GET    /projects                      课题列表（学生只见自己/成员课题）
POST   /projects                      新建课题
GET    /projects/:id                  课题详情（档案 + 附件）
PATCH  /projects/:id                  编辑 / 关闭课题
POST   /projects/:id/relay            接力课题
POST   /projects/:id/records          新增档案版本
GET    /records/:id                   档案详情（附件 + 评分）
PATCH  /records/:id                   编辑档案
GET    /records/:id/assessments       评分列表
POST   /records/:id/attachments       上传附件（multipart: file，≤10MB）
GET    /attachments/:id/file          下载附件
DELETE /attachments/:id               删除附件
GET    /rubrics                       量规版本与六维锚点
POST   /rubrics/:id/publish           发布量规（管理员）
POST   /assessments                   教师 / 自评 / 同伴评分
GET    /scales    POST /scales        前后测结果（教师录入）
GET    /stats     POST /stats         活动汇总统计（教师录入）
GET    /cobuild   POST /cobuild       班级共建
POST   /cobuild/:id/review            审核共建内容
GET    /report                        成长报告（登录态）
POST   /report/share                  生成家长限时链接
GET    /report/:token                 家长只读报告（唯一匿名接口）
GET    /quick-records                 最近 30 条随手记
POST   /quick-records                 随手记（无课题时自动建「我的随手记」）
```

附件白名单：`.doc .docx .xls .xlsx .pdf .txt .csv .png .jpg .jpeg .webp .gif`。

## 五、源码结构

```
apps/miniprogram/
├── app.js / app.json / app.wxss     全局会话守卫 + V2 共用样式
├── config.js                        接口基址
├── utils/
│   ├── request.js                   request / upload / download 统一拆信封
│   ├── api.js                       V1.0 + 完整 v2 接口封装
│   └── v2.js                        六段字段、等级映射、维度条预处理、登录守卫
├── pages/                           V1.0 13 页 + V2.0 7 页
└── components/                      空态、状态标签
```

**WXML 兼容约定**：模板里不写 `.indexOf()`、`.slice()`、动态键 `form[item.key]` 等表达式，所有展示值在 JS 里预处理成字段；已用脚本校验 20 个 WXML 标签配对与事件方法绑定，全部通过。

## 六、验收

- API：`nest build` + `tsc --noEmit` 通过；
- Web：`tsc --noEmit` + `vite build` 通过；
- 小程序：20 页文件齐全、JS 语法检查通过、WXML 标签配对通过、事件方法全部有实现；
- 线上：V2 接口闭环、Web 页面、角色权限、家长分享链接、附件上传下载，以及 V1.0 登录/预约/反馈回归。
