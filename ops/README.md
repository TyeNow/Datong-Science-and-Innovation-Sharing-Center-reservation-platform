# 运维脚本

## 目录

| 脚本 | 用途 | 风险 |
|---|---|---|
| `backup.sh` | 数据库一键备份（只读，可定时） | 低 |
| `restore.sh` | 数据库一键回滚（覆盖数据） | 高，需显式确认 |
| `restart-watch.sh` | 重启请求守护（配合管理端「重启服务」） | 中 |

---

## backup.sh — 数据库一键备份

### 做什么

用 `pg_dump -Fc`（custom 格式）把 `app` 库备份到 `backups/kechuang_auto_<时间戳>.dump`，
备份后立即用 `pg_restore -l` 校验文件可读，校验失败删除坏文件并报错。
最后按保留策略清理旧备份（默认保留最近 14 份，只删 `kechuang_auto_` 前缀，不碰手工备份）。

### 安装与运行

```sh
chmod +x /opt/kechuang-platform/ops/backup.sh

# 手动执行一次
sh /opt/kechuang-platform/ops/backup.sh

# 定时（每天 03:00 全量备份，写 /etc/cron.d）
cat > /etc/cron.d/kechuang-backup <<'EOF'
0 3 * * * root /opt/kechuang-platform/ops/backup.sh >/dev/null 2>&1
EOF
chmod 644 /etc/cron.d/kechuang-backup
```

可通过环境变量调整：`COMPOSE_DIR`（默认 `/opt/kechuang-platform`）、`BACKUP_KEEP`（保留份数）、
`PG_CONTAINER`（默认 `1Panel-postgresql-mj9s`）。

### 行为约束

| 情况 | 行为 |
|---|---|
| 数据库容器未运行 / DATABASE_URL 缺失 | 报错退出，不生成空备份 |
| pg_dump 失败 | 删除临时文件，不留下半截备份 |
| 备份校验失败 | 删除坏文件并报错 |
| 已有备份任务在跑 | 加锁跳过，不叠加 |
| 清理旧备份 | 只删 `kechuang_auto_` 前缀，保留最近 N 份 |

日志：`ops/backup.log`。

---

## restore.sh — 数据库一键回滚

> ⚠️ **高危：会覆盖当前数据库全部数据。** 执行前务必确认目标备份。

### 用法

```sh
# 1) 先 dry-run 预检（不带 CONFIRM，只校验不回滚，强烈建议先跑这一步）
sh /opt/kechuang-platform/ops/restore.sh kechuang_auto_20261214_030000.dump

# 2) 确认无误后再真正执行
CONFIRM=1 sh /opt/kechuang-platform/ops/restore.sh kechuang_auto_20261214_030000.dump

# 若要用非自动备份（如手工/交接 dump）回滚，需额外 FORCE=1
CONFIRM=1 FORCE=1 sh /opt/kechuang-platform/ops/restore.sh /path/to/old.dump
```

### 六重保护

1. 必须显式 `CONFIRM=1`，否则只 dry-run；
2. 回滚前自动把**当前状态**备份成 `pre_restore_safety_<时间戳>.dump`，选错目标也能救回；
3. 校验目标是有效的 pg_dump custom 文件；
4. 校验 dump 含本项目特征表（`users`/`reservations`），拒绝恢复无关库；
5. 非 `kechuang_auto_` 前缀的文件需 `FORCE=1`；
6. 恢复时停 API 避免写操作交错，恢复后重启并轮询健康检查。

### 失败处理

`pg_restore` 失败时会重新启动 API 并打印安全备份位置。数据库可能处于中间状态，
此时应保持冷静，用第 2 步的安全备份或最近的自动备份重新回滚，不要反复盲试。

日志：`ops/restore.log`。

---

## restart-watch.sh — 重启请求守护脚本

### 它解决什么

管理员在「系统设置」页点「重启服务」后，API 并不直接执行重启，只做两件事：

1. 把 `{ nonce, requested_at, requested_by }` 写进 `system_settings` 表的 `restart_request` 行；
2. 立刻返回，界面显示「已提交，等待执行」。

真正执行重启的是宿主上的本脚本。它轮询这张表，看到有未处理的请求就执行
`docker compose up -d --force-recreate web api`，并把该请求标记为已处理。

标记的动作放在重启**之前**（先认领，再执行）。理由写在 `restart-watch.sh` 的注释里：
容器刚起来时可能连不上库，回写会失败，那就会导致下一轮再重启一次 —— 服务被动重启
对正在使用的老师是能感知的。宁可「请求被吃掉但没重启成功，管理员再点一次」，
也不要「悄悄重启两次」。

### 为什么不让 API 直接重启

API 跑在 Docker 容器里。镜像内没有 docker 客户端，compose 文件也不在容器内。
把宿主的 `/var/run/docker.sock` 挂进容器确实能让它直接执行，
但那等于把宿主 root 权限交给任何能在容器里执行代码的人 —— 这条路不能走。

「置位 + 宿主轮询」是这类场景的标准做法：权限边界清晰，
容器被攻破也碰不到宿主的 docker。

### 安装（宿主 root）

```sh
# 1. 脚本已经在仓库里，部署时随仓库一起到 /opt/kechuang-platform/ops/
chmod +x /opt/kechuang-platform/ops/restart-watch.sh

# 2. 建日志目录
mkdir -p /opt/kechuang-platform/ops

# 3. 装 crontab（每 15 秒一次）
cat > /etc/cron.d/kechuang-restart-watch <<'EOF'
* * * * * root sleep 10; /opt/kechuang-platform/ops/restart-watch.sh
* * * * * root sleep 25; /opt/kechuang-platform/ops/restart-watch.sh
* * * * * root sleep 40; /opt/kechuang-platform/ops/restart-watch.sh
* * * * * root sleep 55; /opt/kechuang-platform/ops/restart-watch.sh
EOF
chmod 644 /etc/cron.d/kechuang-restart-watch

# 4. 验证
crontab -l 2>/dev/null; ls -l /etc/cron.d/kechuang-restart-watch
sh -n /opt/kechuang-platform/ops/restart-watch.sh   # 语法检查
```

> 为什么用 4 条 `sleep` 而不是 `*/15`：
> crontab 的 `*/15` 会精确对齐到 0/15/30/45 分，四条错开 10 秒的
> `sleep` 能把实际轮询间隔压到 15 秒且不会同时打在同一秒。

### 行为约束

| 情况 | 行为 |
|---|---|
| 无重启请求 | 静默退出，不写日志 |
| 请求已处理（`handled_at` 非空） | 跳过，不重复执行 |
| 认领成功但重启失败 | 记日志；管理员可在界面上再点一次「重启服务」 |
| 请求超过 10 分钟 | 标记为已处理并放弃（防止脚本停摆后连环重启） |
| API 容器正在重启，`docker exec` 失败 | 跳过本轮，下一轮再看，不丢请求 |
| 重启失败 | 写日志，界面仍显示等待，下一轮会重试 |

### 手动执行一次（调试用）

```sh
sh /opt/kechuang-platform/ops/restart-watch.sh
tail -20 /opt/kechuang-platform/ops/restart-watch.log
```

### 日志

`/opt/kechuang-platform/ops/restart-watch.log`，只记关键事件（执行、完成、失败、过期）。
正常轮询不写日志，避免日志被无意义内容灌满。
