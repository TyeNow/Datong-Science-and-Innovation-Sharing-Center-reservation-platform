#!/bin/sh
# V2.9.4 · 数据库一键备份脚本（跑在宿主机上）
#
# 做什么：
#   用 pg_dump 的 custom 格式（-Fc）备份 app 库到 backups/ 目录，
#   备份后立即用 pg_restore -l 校验文件可读，并按保留策略清理旧备份。
#
# 为什么用 custom 格式：
#   · 单文件、可压缩、可用 pg_restore 选择性恢复；
#   · 比纯 .sql 更安全地处理大数据与二进制列；
#   · 交接资料里的历史备份也都是这个格式，恢复流程一致。
#
# 安全边界：
#   · 只读数据库（pg_dump 不写业务数据）；
#   · 备份文件落地后校验，校验失败立即删除坏文件并报错；
#   · 清理只删本脚本生成的、符合命名前缀的旧备份，不碰其它文件。
#
# 部署位置：/opt/kechuang-platform/ops/backup.sh
# 运行方式：手动，或 crontab 定时（安装说明见 ops/README.md）
#
# 依赖：
#   DATABASE_URL —— 从 /opt/kechuang-platform/.env.cloud 读取
#   docker       —— 宿主自带；pg_dump 在 postgres 容器内

set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/opt/kechuang-platform}"
ENV_FILE="$COMPOSE_DIR/.env.cloud"
BACKUP_DIR="$COMPOSE_DIR/backups"
OPS_DIR="$COMPOSE_DIR/ops"
LOG_FILE="$OPS_DIR/backup.log"
PG_CONTAINER="${PG_CONTAINER:-1Panel-postgresql-mj9s}"
PREFIX="kechuang_auto_"
# 保留最近 N 份自动备份（手动备份和其它前缀的文件不受影响）
KEEP="${BACKUP_KEEP:-14}"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "[backup] $*" >> "$LOG_FILE" 2>/dev/null || true
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "[backup] $*"
}

# 并发锁：避免定时任务与手动执行叠加产生半截备份
LOCK_DIR="/tmp/kechuang-backup.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  log "已有备份任务在运行，退出"
  exit 0
fi
cleanup() { rmdir "$LOCK_DIR" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

[ -f "$ENV_FILE" ] || { log "找不到 $ENV_FILE，退出"; exit 1; }
# shellcheck disable=SC1090
. "$ENV_FILE"
[ -n "${DATABASE_URL:-}" ] || { log "DATABASE_URL 未设置，退出"; exit 1; }

# 从 DATABASE_URL 解析用户名/库名/密码。
# URL 形如 postgresql://user:pass@host:5432/app?...
DB_USER="$(printf '%s' "$DATABASE_URL" | sed -E 's#^postgresql://([^:]+):.*#\1#')"
DB_PASS="$(printf '%s' "$DATABASE_URL" | sed -E 's#^postgresql://[^:]+:([^@]+)@.*#\1#')"
DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#.*@[^/]+/([^?]+).*#\1#')"
[ -n "$DB_USER" ] && [ -n "$DB_PASS" ] && [ -n "$DB_NAME" ] || { log "DATABASE_URL 解析失败，退出"; exit 1; }

# 确认数据库容器在跑
if ! docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  log "数据库容器 $PG_CONTAINER 未运行，退出"
  exit 1
fi

mkdir -p "$BACKUP_DIR" "$OPS_DIR"

TS="$(date '+%Y%m%d_%H%M%S')"
FILE="$PREFIX$TS.dump"
TMP="$FILE.tmp"

log "开始备份 $DB_NAME -> $FILE"

# pg_dump 写到临时文件，成功且校验通过后再改名，避免留下半截备份被误当有效文件。
if docker exec -e PGPASSWORD="$DB_PASS" "$PG_CONTAINER" \
    pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc -f "/tmp/$TMP" 2>>"$LOG_FILE"; then
  docker exec "$PG_CONTAINER" cat "/tmp/$TMP" > "$BACKUP_DIR/$TMP"
  docker exec "$PG_CONTAINER" rm -f "/tmp/$TMP"
else
  log "pg_dump 失败"
  docker exec "$PG_CONTAINER" rm -f "/tmp/$TMP" 2>/dev/null || true
  exit 1
fi

[ -s "$BACKUP_DIR/$TMP" ] || { log "备份文件为空，退出"; rm -f "$BACKUP_DIR/$TMP"; exit 1; }

# 校验：pg_restore -l 能列出目录即视为有效备份
if docker exec -e PGPASSWORD="$DB_PASS" -i "$PG_CONTAINER" \
    pg_restore -l < "$BACKUP_DIR/$TMP" > /dev/null 2>>"$LOG_FILE"; then
  mv "$BACKUP_DIR/$TMP" "$BACKUP_DIR/$FILE"
else
  log "备份校验失败，删除坏文件"
  rm -f "$BACKUP_DIR/$TMP"
  exit 1
fi

SIZE="$(du -h "$BACKUP_DIR/$FILE" | cut -f1)"
log "备份完成：$FILE（$SIZE）"

# 保留策略：只清理本脚本前缀的自动备份，保留最近 KEEP 份
COUNT="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "$PREFIX*.dump" | wc -l | tr -d ' ')"
if [ "$COUNT" -gt "$KEEP" ]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "$PREFIX*.dump" \
    -printf '%T@ %p\n' | sort -n | head -n "$((COUNT - KEEP))" | cut -d' ' -f2- |
  while IFS= read -r old; do
    rm -f "$old"
    log "清理旧备份：$(basename "$old")"
  done
fi

log "当前自动备份数：$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "$PREFIX*.dump" | wc -l | tr -d ' ')"
