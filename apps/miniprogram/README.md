# 大同科创共享中心预约平台 · 微信小程序

原生小程序（WXML/WXSS/JS），不引入 Taro / uni-app：现有 Web 是 React + antd，服务器只有 3.7GB 内存，
再加一套构建链得不偿失。小程序只消费后端已有的 REST 接口，配色与文案沿用 `docs/design-tokens.*`。

**2026-11 新增**：首页「问 AI 助手」入口（`pages/ai`）与成果博客详情页（`pages/showcase-detail`）。
AI 走 `/ai/status` + `/ai/chat` 公开接口，密钥只在服务器；成果详情读 `/showcases/:id` 的图文块，
后台「成果管理 → 编辑图文」改完两端同时生效。图片走站点静态资源 `https://dt.ty2c.com/gallery/**`。

## 一、怎么打开

1. 微信开发者工具 → 导入项目 → 目录选 `apps/miniprogram`
2. AppID 填你自己的小程序 AppID（骨架里写的是 `touristappid`，游客模式无法真机调试）
3. 首次运行需在「详情 - 本地设置」勾选 **不校验合法域名**（若接口还没在微信后台登记）

## 二、接口域名（上线必做）

小程序只能请求**已备案的 https 域名**，IP 直连会被基础库静默拦截（只 fail，不给原因）。

微信公众平台 → 开发 → 开发管理 → 服务器域名 → request 合法域名，加一条：

```
https://dt.ty2c.com
```

改完在开发者工具「详情 - 域名信息」里能看到才算生效。

接口基址只在 `config.js` 一处：

```js
baseUrl: 'https://dt.ty2c.com/api/v1'
```

## 三、登录与注册（2026-11 口径，都不静默建号）

| 路径 | 说明 | 前提 |
|---|---|---|
| 微信一键登录 | 已绑定的微信直接进；未绑定时用账号密码核对一次本人身份 | 已绑定的微信，或有可用的学校账号 |
| 账号密码 | 学生「班级 姓名」/ 教师 18 位身份证号 + 密码 | 无 |
| 自助注册 | 小程序内提交；在册名单内学生免审核直接开通，教师与名单外学生由实验员审核 | — |

**账号口径**：G 前缀已废除。教师账号就是 18 位身份证号码本身（历史 G 账号仅登录兼容），
学生账号由「班级 姓名」生成。新注册流程不采集手机号。

**为什么新增账号密码绑定**：2026-11 起新注册账号没有 `phone`，原来的手机号绑定路径对他们无效，
所以微信首次绑定改用「账号 + 密码」自证身份（与密码登录共用限流）；老账号仍可切到「登记手机号」核对。
**为什么不做 getPhoneNumber 自动取号**：那是企业主体小程序的能力，个人主体拿不到，
手写手机号或账号密码在两种主体下都能用。

后端对应接口：

- `POST /auth/register` `{ role, name, class_name | principal, password, confirm_password }`
- `POST /auth/wx/login` `{ code }` → `{ need_bind: true }` 或登录响应
- `POST /auth/wx/bind-by-account` `{ code, principal, password }` → 登录响应（主路径）
- `POST /auth/wx/bind` `{ code, phone }` → 登录响应（兼容已登记手机号的老账号）
- `POST /auth/wx/unbind`（需登录）

### 服务端需要两个环境变量

不加这两个变量时，`/auth/wx/login` 会返回 `50301 小程序登录尚未在服务端启用`，
小程序会明确提示"请先用账号密码登录"——不会卡死，但微信一键登录用不了。
当前服务器 `.env.cloud` 未配置这两项，且 `project.config.json` 的 `appid` 仍是 `touristappid`（游客模式），
所以**登录页默认落在「账号密码」**。启用一键登录需要两步：把 `appid` 换成真实小程序 AppID，并配置下面两个变量；
之后把 `pages/login/login.js` 的 `mode` 默认值改回 `'wx'` 即可。

在服务器 `/opt/kechuang-platform/.env.cloud` 追加：

```
WX_APPID=wx1234567890abcdef
WX_SECRET=你的 AppSecret
```

然后 `docker compose -f docker-compose.cloud.yml up -d api` 重启生效。

> 手机号怎么来：注册时不采集手机号（学生未必有手机）。实验员在后台给班级学生批量补 `phone`，
> 学生才能走微信一键登录；不补也不影响账号密码登录。

## 四、页面与接口对照

| 页面 | 路径 | 主要接口 |
|---|---|---|
| 首页 | `pages/index` | `GET /public/overview`（免登录） |
| 登录 | `pages/login` | `/auth/wx/login`、`/auth/wx/bind`、`/auth/login` |
| 开放课 | `pages/courses` | `GET /courses`、`GET /periods` |
| 课程详情 | `pages/course-detail` | `GET /courses/:id`、`POST /courses/:id/enrollments` |
| 我的实验 | `pages/requests` | `GET /experiment-requests`、`GET /reservations` |
| 预约实验室 | `pages/booking` | `GET /labs`、`POST /reservations`（仅教师/管理员） |
| 自主实验申请 | `pages/request-new` | `POST /experiment-requests` |
| 申请详情 | `pages/request-detail` | `GET /experiment-requests/:id`、`.../withdraw` |
| 通知 | `pages/notifications` | `/notifications`、`unread-count`、`read-all` |
| 我的 | `pages/me` | `/auth/me`、`/auth/change-password`、`/auth/wx/unbind` |

### 角色边界（与 Web 一致）

- **学生**：可报名开放课、提交自主实验申请；**不能**直接占用实验室（`POST /reservations` 返回 403）。
  进预约页会被引导到自主实验申请。
- **教师**：可预约实验室、代学生提交申请（代提交只在网页端，小程序不做）。
- **管理/实验员**：审核留在网页端，小程序只做本人事务。

## 五、几个必须知道的实现约束

- **幂等令牌**：`POST /reservations`、`POST /experiment-requests`、`POST /courses/:id/enrollments`
  都要求 `client_token`（UUID v4）。页面里用 `utils/request.js` 的 `clientToken()` 生成，
  提交成功后必须换新令牌，否则下次提交会被判成"同令牌不同内容"（40913）。
- **提交时间格式**：后端 `due_at`、`starts_at` 是带时区 ISO，iOS 只认 `yyyy/MM/dd HH:mm:ss`，
  `utils/format.js` 里统一做了替换，不要在页面里直接 `new Date(iso)`。
- **令牌存储**：小程序没有 `sessionStorage`，改存 `wx.setStorageSync`（`utils/request.js`）。
  改密后后端会让旧令牌失效，因此改密成功即清会话并跳登录。
- **状态文案**：`utils/status.js` 与 `apps/web/src/lib/status.ts` 是同一套口径，两端要一起改。

## 六、自测方式（不起开发者工具也能验）

页面逻辑可以用最小 `wx` 运行时 + 真实接口驱动，脚本在仓库外不属于交付物，思路如下：

```js
global.wx = { request, getStorageSync, setStorageSync, showToast, showModal, ... };
global.Page = (def) => { pageDef = def; };
require('pages/index/index.js');   // 拿到 pageDef，注入 setData 后直接调生命周期
```

覆盖：首页概览 → 登录 → 开放课列表 → 课程详情 → 我的实验 → 提交申请 → 申请详情 → 通知 → 我的 → 教师预约 → 学生被拦。
本次 31 项全部通过，后端配合的 22 项接口断言也全绿。
