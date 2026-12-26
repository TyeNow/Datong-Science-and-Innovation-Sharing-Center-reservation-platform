# OPEN-DECISIONS

| Date | Source | Open Item | Related Constraints | Current Leaning | Blocked By | Resolves When | Status |
|------|--------|-----------|---------------------|-----------------|------------|---------------|--------|
| 2026-10-23 | Phase 0 | 账号来源：SSO / 校园账号 / 本地账号 | 学校信息化建设中，暂无明确统一身份接口 | MVP 用本地账号+角色导入（工号/学号），预留对接字段 | waiting-on-external-condition | 若校内有统一身份再升格对接 | OPEN |
| 2026-10-23 | Phase 0 | 通知通道：站内信 vs 短信/企业微信 | 企业微信连接器当前关闭；短信需采购 | MVP 站内信+待办角标；可选导出联系方式 | waiting-on-external-condition | 用户确认企业微信开通后再接 | OPEN |
| 2026-10-23 | Phase 0 | 一体机浏览器内核与分辨率 | 教室一体机型号未锁定 | 按 1920x1080 触屏、Chrome 内核大按钮适配 | waiting-on-external-condition | 拿到一体机型号后微调 | OPEN |
| 2026-10-26 | Phase 1 | btree_gist 在部署库是否可用 | 架构 7.1 主方案依赖 PG EXCLUDE；部署库扩展权限未实测 | 主方案 EXCLUDE；Day-0 `CREATE EXTENSION btree_gist` 探针，失败走 7.2 离散节次降级 | waiting-on-external-condition | Phase 3 首次起库时探针验证 | RESOLVED 2026-10-27：云上 PostgreSQL 18.6 库 `app` 探针通过，`btree_gist` 1.8 已装，`0001_init` 已 apply，约束 `reservations_no_overlap` 为 EXCLUDE USING gist。未走 §7.2。此项关闭不等于系统可上线。 |

## 运行时记录（不关闭 OPEN）

| Date | Item | Result |
|------|------|--------|
| 2026-10-27 | btree_gist Day-0 探针 | **未跑通（本机 Docker/psql）**：脚本已落盘。随后改连 1Panel PostgreSQL 18.6。 |
| 2026-10-27 | btree_gist Day-0 探针（云库 `app` @ 49.234.18.17:5432） | **通过**：TCP 通；用户 `user_bTBCRE` 可 `CREATE DATABASE`/`CREATE EXTENSION`；`btree_gist` 1.8；Prisma `0001_init` applied；`reservations_no_overlap` = EXCLUDE USING gist。密码未写入仓库。§7.2 未应用。应用进程未部署，81 条验收未勾通过。 |
| 2026-10-29 | 应用部署 SSH | **未通**：私钥已解密（不入库）。`49.234.18.17:22` 及常见 SSH 端口 TIMEOUT。5432 仍 OPEN。80 ECONNREFUSED。8080 为 pgAdmin 4，不是 1Panel。本机出口 `118.112.190.141`。Compose 云文件已写 `docker-compose.cloud.yml`（不新建 postgres，80 反代 API）。 |
| 2026-10-26 | Phase 1 | 外校学生是否纳入开放课报名 | 科创中心面向周边学校共享课程，但外校账号体系未建 | MVP 仅本校高中学生；外校共享列 v1.1 | design-decision-to-evaluate | 区域共享需求明确且账号方案就绪 | OPEN |

## 已关闭（升格 ADR）

| Date | Item | Resolution |
|------|------|------------|
| 2026-10-26 | 图标库 Lucide vs @ant-design/icons | 项目总监裁决锁定 @ant-design/icons 6.3.4，一套不混用，禁用 emoji；见 architecture.md 第 23 节 |
