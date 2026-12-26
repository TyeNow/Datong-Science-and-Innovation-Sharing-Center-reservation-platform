#!/bin/sh
# V2.9.4 · 数据库一键回滚脚本（跑在宿主机上）
#
# ⚠️ 高危操作：会覆盖当前数据库全部数据。务必先读下面的保护机制。
#
# 用法：
#   CONFIRM=1 sh /opt/kechuang-platform/ops/restore.sh <备份文件名或完整路径>
#   # 不带 CONFIRM=1 时只做预检并打印将要执行的动作，不真正回滚。
#
# 多重保护（防止误操作毁库）：
#   1) 必须显式设置 CONFIRM=1 才执行；否则仅 dry-run 预检。
#   2) 回滚前自动对"当前状态"再备份一份（rollback-safety net），
#      万一回滚目标选错，还能从这份里恢复回来。
#   3) 校验目标备份是有效 pg_dump custom 文件（pg_restore -l 可读）。
#   4) 校验目标备份确实属于本项目的库（dump 里含 app 业务表特征）。
#   5) 拒绝回滚到"自动备份之外的陌生文件"需额外 FORCE=1，
#      防止误把交接资料里的旧 dump 当成最新备份恢复。
#   6) 恢复过程停 API（避免写操作与新库交错），恢复后重启并做健康检查。
#
# 部署位置：/opt/kechuang-platform/ops/restore.sh
#
# 依赖：
#   DATABASE_URL —— 从 /opt/kechuang-platform/.env.cloud 读取
#   docker       —— 宿主自带

set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/opt/kechuang-platform}"
ENV_FILE="$COMPOSE_DIR/.env.cloud"
BACKUP_DIR="$COMPOSE_DIR/backups"
OPS_DIR="$COMPOSE_DIR/ops"
LOG_FILE="$OPS_DIR/restore.log"
PG_CONTAINER="${PG_CONTAINER:-1Panel-postgresql-mj9s}"
API_CONTAINER="kechuang-api"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.cloud.yml"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "[restore] $*" >> "$LOG_FILE" 2>/dev/null || true
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "[restore] $*"
}

TARGET_ARG="${1:-}"
if [ -z "$TARGET_ARG" ]; then
  echo "用法：CONFIRM=1 sh $0 <备份文件名或完整路径>"
  echo "      不带 CONFIRM=1 时仅做 dry-run 预检。"
  exit 1
fi

# 相对名默认在 backups/ 下找
case "$TARGET_ARG" in
  /*) TARGET="$TARGET_ARG" ;;
  *)  TARGET="$BACKUP_DIR/$TARGET_ARG" ;;
esac

[ -f "$ENV_FILE" ] || { log "找不到 $ENV_FILE，退出"; exit 1; }
# shellcheck disable=SC1090
. "$ENV_FILE"
[ -n "${DATABASE_URL:-}" ] || { log "DATABASE_URL 未设置，退出"; exit 1; }

DB_USER="$(printf '%s' "$DATABASE_URL" | sed -E 's#^postgresql://([^:]+):.*#\1#')"
DB_PASS="$(printf '%s' "$DATABASE_URL" | sed -E 's#^postgresql://[^:]+:([^@]+)@.*#\1#')"
DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#.*@[^/]+/([^?]+).*#\1#')"
[ -n "$DB_USER" ] && [ -n "$DB_PASS" ] && [ -n "$DB_NAME" ] || { log "DATABASE_URL 解析失败，退出"; exit 1; }

[ -f "$TARGET" ] || { log "备份文件不存在：$TARGET"; exit 1; }
[ -s "$TARGET" ] || { log "备份文件为空：$TARGET"; exit 1; }

docker ps --format '{{.Names}}' | grep -qx "$PG_CONTAINER" || { log "数据库容器未运行，退出"; exit 1; }

# 保护 3：校验备份文件是有效 custom dump
if ! docker exec -e PGPASSWORD="$DB_PASS" -i "$PG_CONTAINER" \
    pg_restore -l < "$TARGET" > /tmp/kechuang-restore-list.txt 2>>"$LOG_FILE"; then
  log "目标备份不是有效的 pg_dump 文件，退出"
  exit 1
fi

# 保护 4：确认 dump 里含本项目特征表（reservations + users）
if ! grep -q 'TABLE DATA.*public.reservations\|TABLE DATA.*reservations' /tmp/kechuang-restore-list.txt \
   || ! grep -q 'TABLE DATA.*public.users\|TABLE DATA.*users' /tmp/kechuang-restore-list.txt; then
  log "目标备份缺少本项目特征表（users/reservations），拒绝回滚"
  rm -f /tmp/kechuang-restore-list.txt
  exit 1
fi
TABLE_COUNT="$(grep -c 'TABLE DATA' /tmp/kechuang-restore-list.txt || true)"
rm -f /tmp/kechuang-restore-list.txt

# 保护 5：陌生文件（非 kechuang_auto_ 前缀）需 FORCE=1
case "$(basename "$TARGET")" in
  kechuang_auto_*) ;;
  *)
    if [ "${FORCE:-0}" != "1" ]; then
      log "目标非自动备份（$(basename "$TARGET")）。如确认要用它回滚，请追加 FORCE=1"
      exit 1
    fi
    ;;
esac

log "预检通过：$TARGET（含 $TABLE_COUNT 张表数据）"

# dry-run：不带 CONFIRM=1 只预检，不执行
if [ "${CONFIRM:-0}" != "1" ]; then
  echo "=== DRY RUN（未执行回滚）==="
  echo "目标备份：$TARGET"
  echo "目标库：  $DB_NAME（用户 $DB_USER）"
  echo "将执行：  自动备份当前状态 -> 停 $API_CONTAINER -> pg_restore -> 起 $API_CONTAINER -> 健康检查"
  echo "确认请执行：CONFIRM=1 sh $0 $TARGET_ARG"
  exit 0
fi

# 并发锁
LOCK_DIR="/tmp/kechuang-restore.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  log "已有回滚任务在运行，退出"
  exit 1
fi
cleanup() { rmdir "$LOCK_DIR" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

# 保护 2：回滚前先备份当前状态，作为可回退的安全网
SAFETY="pre_restore_safety_$(date '+%Y%m%d_%H%M%S').dump"
log "回滚前安全备份当前状态 -> $SAFETY"
if ! docker exec -e PGPASSWORD="$DB_PASS" "$PG_CONTAINER" \
    pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc -f "/tmp/$SAFETY" 2>>"$LOG_FILE"; then
  log "安全备份失败，终止回滚"
  exit 1
fi
docker exec "$PG_CONTAINER" cat "/tmp/$SAFETY" > "$BACKUP_DIR/$SAFETY"
docker exec "$PG_CONTAINER" rm -f "/tmp/$SAFETY"
log "安全备份已保存：$BACKUP_DIR/$SAFETY"

# 停 API，避免回滚过程中有写操作落到新库
log "停止 API 容器"
docker stop "$API_CONTAINER" >> "$LOG_FILE" 2>&1 || { log "停 API 失败，终止回滚"; exit 1; }

# 执行恢复：--clean --if-exists --no-owner 保证覆盖干净且不依赖原 owner
log "开始恢复 $TARGET -> $DB_NAME"
if docker exec -e PGPASSWORD="$DB_PASS" -i "$PG_CONTAINER" \
    pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner < "$TARGET" 2>>"$LOG_FILE"; then
  log "pg_restore 完成"
else
  log "pg_restore 失败！数据库可能处于中间状态，请人工介入；安全备份在 $BACKUP_DIR/$SAFETY"
  docker start "$API_CONTAINER" >> "$LOG_FILE" 2>&1 || true
  exit 1
fi

# 起 API
log "启动 API 容器"
cd "$COMPOSE_DIR"
docker compose -f docker-compose.cloud.yml up -d api >> "$LOG_FILE" 2>&1 || { log "启动 API 失败，请人工介入"; exit 1; }

# 等待并健康检查
i=0
HEALTH_OK=0
while [ "$i" -lt 30 ]; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' https://dt.ty2c.com/api/v1/health 2>/dev/null || echo 000)"
  if [ "$CODE" = "200" ]; then
    HEALTH_OK=1
    break
  fi
  sleep 2
  i=$((i + 1))
done

if [ "$HEALTH_OK" = "1" ]; then
  log "回滚完成且健康检查通过：$TARGET"
else
  log "回滚后健康检查未通过（API 可能仍在启动），请人工确认；安全备份在 $BACKUP_DIR/$SAFETY"
fi
