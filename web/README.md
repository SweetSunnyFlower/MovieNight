# Movie Night Version Admin

Go 服务提供 App 版本接口、GitHub Release APK 异步缓存和 React 管理后台。

额外接口 `GET /api/site-sources?refresh=1` 会从站长资源站 Pro 抓取影视资源站，
验证 CMS JSON 接口，并将结果缓存到 `data/site-sources.json` 12 小时。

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

也可以构建 Docker 镜像：

```bash
make docker
docker run --rm -p 8080:8080 \
  -e SESSION_SECRET='at-least-32-random-characters' \
  -v "$PWD/data:/app/data" \
  -v "$PWD/config.yaml:/app/config.yaml:ro" \
  movie-night-version-admin
```
