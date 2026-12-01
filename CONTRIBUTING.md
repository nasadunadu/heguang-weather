# Contributing · 贡献指南

欢迎提交 Issue 与 Pull Request 一起完善「和光天气」。

## 本地开发流程

1. Fork 本仓库并创建你的功能分支：`git checkout -b feat/your-feature`
2. 安装依赖并启动开发服务器：
   ```bash
   npm install
   npm run dev
   ```
3. 提交前必须通过以下全部检查：
   ```bash
   npm run typecheck
   npm run build
   node --check server/regeo-proxy.mjs
   npm run check:secrets
   ```

## 提交规范与安全红线

- **严禁提交任何真实 API Key、Token、`.env`、私钥、个人坐标/地址或服务器 IP**。
- 修改前端核心资源（`index.html`、`manifest.webmanifest`、图标等）并准备线上发布时，请同步递增 `public/sw.js` 中的 `CACHE_NAME`。
- 保持 `server/regeo-proxy.mjs` 零第三方依赖，确保兼容 Node.js 18+ 原生运行。
- PR 描述请写明改动动机、测试方法，UI 类改动建议附上移动端截图。
