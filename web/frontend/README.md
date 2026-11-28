# Version Admin Frontend

React + Vite + Tailwind CSS + shadcn/ui 管理后台。

```bash
npm install
npm run dev
```

开发服务器会将 `/api` 和 `/downloads` 代理到 `http://localhost:8080`。

生产构建：

```bash
npm run build
```

构建产物位于 `dist/`，由 Go 服务嵌入并作为单个二进制部署。
