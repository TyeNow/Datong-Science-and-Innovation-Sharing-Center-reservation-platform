#!/bin/sh
# V2.6.4 · 重启请求守护脚本（跑在宿主机上）
#
# 为什么需要它：
#   API 跑在 Docker 容器里，镜像内没有 docker 客户端，也没有挂 docker.sock
#   ——挂 socket 等于把宿主 root 权限交给容器，安全上不能接受。
#   所以「管理员点重启」这件事由 API 只做置位（写 system_settings 表），
#   真正的 docker compose 重启由本脚本在宿主上执行。
#
# 工作方式：
#   每 15 秒查一次 system_settings 里的 restart_request：
#     · 有请求且未被处理（handled_at 为空）→ 执行重启，回写 handled_at；
#     · 同一 nonce 不重复执行（回写 handled_at 就是幂等标记）；
#     · 请求超过 10 分钟还没被执行 → 视为过期，标记放弃。
#
# 部署位置：/opt/kechuang-platform/ops/restart-watch.sh
# 运行方式：root 的 crontab，每 15 秒一次（安装说明见 ops/README.md）
#
# 依赖：
#   DATABASE_URL —— 从 /opt/kechuang-platform/.env.cloud 读取
#   docker      —— 宿主自带

set -eu

COMPOSE_DIR="${COMPOSE_DIR:-/opt/kechuang-platform}"
ENV_FILE="$COMPOSE_DIR/.env.cloud"
OPS_DIR="$COMPOSE_DIR/ops"
LOG_FILE="$OPS_DIR/restart-watch.log"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "[restart-watch] $*" >> "$LOG_FILE"
}

# 并发锁：cron 里 4 条任务错开 10 秒，但一台机器上仍可能出现
# 「上一轮还在 docker restart，这一轮又起来了」。两次重启叠在一起
# 会让容器处于半启动状态，所以这里用 mkdir 做原子锁：
# mkdir 成功才继续，失败说明有人在跑，直接退出。
LOCK_DIR="/tmp/kechuang-restart-watch.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  exit 0
fi
# 无论正常退出还是中途报错，都要把锁放掉 —— 锁留在那里会让后续所有重启都失效。
cleanup() { rmdir "$LOCK_DIR" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

[ -f "$ENV_FILE" ] || { log "找不到 $ENV_FILE，退出"; exit 0; }
# shellcheck disable=SC1090
. "$ENV_FILE"

[ -n "${DATABASE_URL:-}" ] || { log "DATABASE_URL 未设置，退出"; exit 0; }
[ -f "$OPS_DIR/restart-helper.js" ] || { log "找不到 restart-helper.js，退出"; exit 0; }

# 从源码目录找 helper（部署后 ops/ 就在 COMPOSE_DIR 下）
HELPER="$OPS_DIR/restart-helper.js"

# 读当前的重启请求。API 容器可能正在重启，此时 docker exec 会失败，
# 失败就跳过这一轮，下次再看 —— 不能因为容器抖动就丢掉请求。
VALUE="$(docker exec -i kechuang-api node - read < "$HELPER" 2>/dev/null || true)"
[ -n "$VALUE" ] || exit 0

# 从 JSON 抠字段。字段位置固定，用 sed 而不是 jq（宿主不一定装了 jq）。
NONCE="$(printf '%s' "$VALUE" | sed -n 's/.*"nonce"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
HANDLED="$(printf '%s' "$VALUE" | sed -n 's/.*"handled_at"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
REQUESTED_AT="$(printf '%s' "$VALUE" | sed -n 's/.*"requested_at"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"

[ -n "$NONCE" ] || exit 0
# 已处理过：同一个请求不重复执行
[ -z "$HANDLED" ] || exit 0

# 过期保护：请求超过 10 分钟还没被执行就放弃。
# 避免守护脚本停摆期间攒下的旧请求，在恢复后一次性连环重启。
if [ -n "$REQUESTED_AT" ]; then
  REQUESTED_EPOCH="$(date -d "$REQUESTED_AT" +%s 2>/dev/null || echo 0)"
  if [ "$REQUESTED_EPOCH" -gt 0 ]; then
    AGE=$(( $(date +%s) - REQUESTED_EPOCH ))
    if [ "$AGE" -gt 600 ]; then
      log "请求 $NONCE 已过期（${AGE}s），放弃执行"
      docker exec -i kechuang-api node - mark "$NONCE" < "$HELPER" >/dev/null 2>&1 || true
      exit 0
    fi
  fi
fi

log "执行重启请求 $NONCE"
cd "$COMPOSE_DIR"

# 先「认领」再执行：把 handled_at 写上，标记这个请求已被本轮处理。
#
# 顺序很关键。放在重启之后回写有两个问题：
#   · 容器刚起来时连不上库，mark 失败 → handled_at 仍为空 → 下一轮又重启一次；
#   · 管理员在界面上看到的还是「等待执行」，直到下一次轮询才变「已完成」。
# 先认领则最坏情况是「请求被吃掉但重启没成功」，管理员可以再点一次；
# 这比「悄悄重启两次」好得多 —— 服务被动重启对使用中的老师是能感知的。
docker exec -i kechuang-api node - mark "$NONCE" < "$HELPER" >/dev/null 2>&1 || true

# 逐个 docker restart 容器，而不是 docker compose restart / up --force-recreate。
#
#   · compose restart：两个服务连着重启时 compose 的时序会打架
#     （后一个被停掉时前一个还没起来，报 "container is not running"）；
#   · up --force-recreate：重建容器时旧容器名还没释放，
#     直接报 "the container name is already in use"。
# docker restart 是「停同一个容器再起它」，不涉及重建与改名，最稳。
#
# 只重启 web 与 api。数据库在另一个容器里（1Panel 托管），
# 重启它影响面太大，而且重启服务也解决不了数据库层面的问题。
FAILED=""
for SVC in web api; do
  CID="$(docker compose -f docker-compose.cloud.yml ps -q "$SVC" 2>/dev/null || true)"
  if [ -z "$CID" ]; then
    log "重启失败 $NONCE：找不到 $SVC 容器"
    FAILED="$FAILED $SVC"
    continue
  fi
  if docker restart "$CID" >> "$LOG_FILE" 2>&1; then
    log "已重启 $SVC"
  else
    log "重启失败 $NONCE：$SVC 容器重启出错"
    FAILED="$FAILED $SVC"
  fi
done

# 等容器真正起来再记完成，否则「已完成」比实际可用早了十几秒
i=0
while [ "$i" -lt 30 ]; do
  if docker ps --format '{{.Names}}' | grep -qx kechuang-api; then
    sleep 3
    break
  fi
  sleep 2
  i=$((i + 1))
done

if [ -z "$FAILED" ]; then
  log "重启完成 $NONCE"
else
  log "重启部分失败 $NONCE（$FAILED），详见 $LOG_FILE"
fi
