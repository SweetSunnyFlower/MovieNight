#!/usr/bin/env bash

set -Eeuo pipefail

APP_NAME="movie-night-admin"
APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$APP_DIR/frontend"
ECOSYSTEM_FILE="$APP_DIR/ecosystem.config.cjs"
CONFIG_FILE="${CONFIG_FILE:-$APP_DIR/config.yaml}"
NEXT_BINARY="$APP_DIR/.web-server.next"

export CONFIG_FILE

log() {
  printf '[deploy] %s\n' "$*"
}

fail() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  if [[ -e "$NEXT_BINARY" ]]; then
    rm -f -- "$NEXT_BINARY"
  fi
}

for command in node npm go pm2; do
  command -v "$command" >/dev/null 2>&1 || fail "未找到命令：$command"
done

[[ -f "$CONFIG_FILE" ]] || fail "配置文件不存在：$CONFIG_FILE"
[[ -f "$ECOSYSTEM_FILE" ]] || fail "PM2 配置不存在：$ECOSYSTEM_FILE"
[[ -f "$FRONTEND_DIR/package-lock.json" ]] || fail "前端缺少 package-lock.json"

mkdir -p "$APP_DIR/data" "$APP_DIR/logs"
trap cleanup EXIT

log "安装前端依赖"
if [[ "${SKIP_NPM_INSTALL:-0}" == "1" ]]; then
  log "SKIP_NPM_INSTALL=1，跳过 npm ci"
else
  (
    cd "$FRONTEND_DIR"
    npm ci --no-audit --no-fund
  )
fi

log "构建前端"
(
  cd "$FRONTEND_DIR"
  npm run build
)

log "构建 Go 服务"
(
  cd "$APP_DIR"
  CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "$NEXT_BINARY" ./cmd/server
)
chmod 0755 "$NEXT_BINARY"
mv -f -- "$NEXT_BINARY" "$APP_DIR/web-server"
trap - EXIT

log "启动或重载 PM2：$APP_NAME"
pm2 startOrReload "$ECOSYSTEM_FILE" --update-env
pm2 save
pm2 status "$APP_NAME"

log "部署完成"
