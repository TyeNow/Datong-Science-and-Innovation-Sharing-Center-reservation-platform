# 大同科创共享中心预约平台 · 独立体验站

- 地址：https://tyenow.github.io/Datong-Science-and-Innovation-Sharing-Center-reservation-platform/
- 版本：V2.9.7
- 说明：本体验站由真实前端构建产物 `apps/web/dist` 生成，所有 `/api/v1/*` 请求由 `demo-api.js` 在浏览器内以演示数据应答，**不连接生产数据库、不使用 dt.ty2c.com**。
- 登录：任意账号密码均可进入演示控制台（默认体验访客为实验员角色，可浏览各角色界面；写入操作只改变前端状态，不会持久化到服务器）。
- V2.9.7 新增功能演示：预约候补排队、智能时段推荐（「荐」角标）、成长档案导出入口、全局搜索（功能直达）、OpenAPI 文档说明；演示数据均为浏览器内模拟，与生产库无关。
- 重新生成：在本地源码根目录执行 `node scripts/build-demo-site.mjs`，再把 `.demo-site/` 内容推送到 `gh-pages` 分支。
