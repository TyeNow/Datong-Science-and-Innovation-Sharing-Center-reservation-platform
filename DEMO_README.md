# 大同科创共享中心预约平台 · 独立体验站

- 地址：https://tyenow.github.io/Datong-Science-and-Innovation-Sharing-Center-reservation-platform/
- 版本：V2.9.10（与当前主分支源码同步构建）
- 说明：本体验站由真实前端源码按 `apps/web/.demo-dist`（Vite base 指向体验站子路径）构建生成，所有 `/api/v1/*` 请求由 `demo-api.js` 在浏览器内以演示数据应答，**不连接生产数据库、不使用 dt.ty2c.com**。
- **已删除全部真实图片与原有真实成果**：不打包 gallery/ 真实活动照片，实验室与成果封面全部替换为原创 SVG 矢量插画；原有真实成果已移除，仅保留 4 条明确标注「演示」的虚构图文条目（点击可查看完整图文详情）。访客新建的数据只在内存中生效，刷新恢复初始状态。

## 体验账号与密码

登录页直接展示下方三张演示账号卡，支持一键登录，也可手动输入：

| 角色 | 登录账号 | 密码 | 说明 |
| --- | --- | --- | --- |
| 管理员 / 实验员 | `demo_admin` | `Demo@2026` | 全部后台与审核权限演示 |
| 指导教师 | `demo_teacher` | `Demo@2026` | 预约实验室、审批学生申请、查看班级成果 |
| 学生 | `demo_student` | `Demo@2026` | 预约 / 候补、提交实验申请、发布个人成果 |

- 登录后点击左下角「DEMO · V2.9.10 独立体验站 → 切换账号」可随时退回登录页切换其他角色。

## 重新生成

在源码根目录执行（脚本会自动以 `/Datong-Science-and-Innovation-Sharing-Center-reservation-platform/` 为 base 运行一次 Vite 构建到 `apps/web/.demo-dist`）：

```bash
node scripts/build-demo-site.mjs
```

再把 `.demo-site/` 内容推送到 `gh-pages` 分支（包含 `.nojekyll`）。
