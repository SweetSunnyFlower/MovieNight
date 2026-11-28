# Movie Night Version Admin

Go 服务提供 App 版本接口、GitHub Release APK 异步缓存和管理后台上传缓存，
以及 React 管理后台。

管理后台的 APK 缓存支持从 GitHub 下载，也支持直接上传不超过 200 MB 的 `.apk`。
上传文件会校验 APK 基本结构，并原子覆盖当前最新 Release 对应的缓存文件。
缓存元数据会记录 APK 的 SHA-256 和来源。GitHub 下载的缓存会与 Release 当前摘要
比对，同版本同文件名但内容被替换时会自动重新下载，不再继续返回旧 APK。
管理员手动上传的 APK 标记为 `upload` 并优先使用；需要重新跟随 GitHub 文件时，
点击“重新缓存”即可。

额外接口 `GET /api/site-sources?refresh=1` 会从站长资源站 Pro 抓取影视与 X 站资源，
验证 CMS JSON 接口并写入 `data/site-sources.db`。普通读取始终来自 SQLite，
不再使用 12 小时文件缓存。

管理后台通过管理接口
`GET /api/admin/site-sources/sync-stream?category=video|x` 执行同步。该接口使用
Server-Sent Events 实时返回 `start`、`progress`、`saving`、`done` 或 `error`
事件。抓取阶段最多同时解析 10 个站点，避免对来源站产生突发连接压力。
遇到网络错误、`429` 或临时 `5xx` 时会自动指数退避重试，最多尝试 3 次，并遵守来源站
返回的 `Retry-After`。

联网同步现在只解析站点信息并实时写入 SQLite，不再验证 CMS API。解析出一个站点后，
管理页表格会立即新增或更新对应行；每次同步开始时，该分类全部站点状态都会重置为
“未知”，新写入的站点也保持“未知”。站点可用性通过每行的“探测”按钮单独检查，
服务端超时为 2 分钟，结果会
写回 SQLite 并显示为“可用”或“不可用”。
“批量探测”会以最多 4 个并发请求检查当前分类的所有站点，并在每个请求完成后立即更新
对应表格行。

站点列表顺序保存在 SQLite 的 `sort_order` 字段。管理后台可将任意站点“置顶”；
App 自动导入时会按照该顺序处理，因此第一个站点会成为默认激活站点。

## 配置

```bash
cp config.example.yaml config.yaml
```

后台使用配置文件里的明文单账号密码。请限制配置文件权限：

```bash
chmod 600 config.yaml
```

设置环境变量：

```bash
export SESSION_SECRET='at-least-32-random-characters'
export GITHUB_TOKEN='optional-token-for-higher-rate-limit'
```

## 开发

```bash
go run ./cmd/server -config config.yaml
cd frontend && npm run dev
```

Vite 会把 `/api` 和 `/downloads` 代理到 `localhost:8080`。

## 构建与部署

```bash
make build
./web-server -config config.yaml
```

部署至少需要 `web-server`、`config.yaml` 和可写的 `data/` 目录。

### PM2 与自动部署

项目提供了 [ecosystem.config.cjs](./ecosystem.config.cjs) 和 [deploy.sh](./deploy.sh)。
PM2 应用名称为 `movie-night-admin`，运行当前目录下的 `web-server`。

首次部署：

```bash
cp config.example.yaml config.yaml
cp Caddyfile.example /etc/caddy/Caddyfile  # 先替换其中的域名
chmod 600 config.yaml

export SESSION_SECRET='at-least-32-random-characters'
export GITHUB_TOKEN='optional-token-for-higher-rate-limit'

npm install -g pm2
pm2 startup
# 执行 pm2 startup 输出的 sudo 命令

./deploy.sh
```

后续每次发布只需执行：

```bash
./deploy.sh
```

脚本会依次执行 `npm ci`、构建前端、构建 Go `web-server`、通过 PM2
`startOrReload` 重启 `movie-night-admin`，最后执行 `pm2 save`。构建失败时不会覆盖
当前正在运行的二进制。已经安装依赖并想跳过 `npm ci` 时，可执行：

```bash
SKIP_NPM_INSTALL=1 ./deploy.sh
```

PM2 重载时使用当前 shell 环境，因此 `SESSION_SECRET` 和可选的 `GITHUB_TOKEN`
需要在执行脚本的终端中设置。自定义配置文件位置可使用
`CONFIG_FILE=/path/to/config.yaml ./deploy.sh`。

### Caddy 反向代理

如果使用 Caddy 反向代理该服务，参考 [Caddyfile.example](./Caddyfile.example)。
其中 `flush_interval -1` 会关闭反向代理缓冲，让 SSE 进度即时到达浏览器：

```caddyfile
movie.example.com {
    encode zstd gzip

    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1
    }
}
```

修改后执行 `caddy validate --config /etc/caddy/Caddyfile` 和
`systemctl reload caddy`。
