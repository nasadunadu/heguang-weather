# Security Policy · 安全政策与防护说明

## 1. 漏洞上报方式

如果你发现任何安全漏洞（包括但不限于密钥泄漏风险、SSRF、限流绕过、XSS 或依赖漏洞），**请勿在公开 Issue 中直接披露利用细节**。

请通过以下任一私密方式联系维护者：
- 使用 GitHub 仓库的 **Security → Report a vulnerability**（Private Vulnerability Reporting）功能提交。
- 我们将在收到报告后的 48 小时内确认并跟进修复。

---

## 2. 本项目内置的安全设计

| 防护层 | 内置机制 |
| :--- | :--- |
| **密钥零前端暴露** | 高德、腾讯、和风 API Key 全部通过服务端 `server/regeo-proxy.mjs` 持有，前端仅请求同源 `/api/*`，打包产物不含密钥。 |
| **同源防爬与防盗链** | Nginx 与 Node 代理双层拦截脚本/爬虫 UA，并校验同源 `Sec-Fetch-Site` / `Referer` / `Origin` 及 `X-Requested-With`；配套 `robots.txt` 禁止索引 `/api/`。 |
| **防限流绕过** | 服务端启用 `TRUST_PROXY=true` 时，优先读取反代覆写的 `X-Real-IP`，否则取 `X-Forwarded-For` 最右一跳（而非客户端可伪造的第 0 跳），叠加 Nginx `limit_req` 与 `limit_conn`。 |
| **配额防刷熔断** | 三层空间网格缓存（1km / 2km / 5.5km）+ 晴朗态省额节流 + 每日硬熔断阈值（默认 `1550` 次/日），防止公网刷流量产生超额账单。 |
| **最小暴露探针** | 公网访问 `/api/health` 仅返回 `{ ok, capabilities }`；详细配额与缓存统计仅对本机直连或携带正确 `X-Health-Token` 的请求开放。 |
| **输入与协议约束** | 仅允许 `GET`/`HEAD`；拦截超长 URL（>512 字节）；严格校验 `lat`/`lon`/`acc` 范围与 `QWEATHER_HOST` 合法域名格式（防 SSRF）。 |
| **响应头加固** | 代理默认下发 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`X-Frame-Options: DENY` 与 `Cache-Control: no-store`。 |
| **前端防 XSS** | 全代码库零 `dangerouslySetInnerHTML` / `innerHTML` / `eval`，所有外部气象与地标字段均经 React 文本转义渲染。 |

---

## 3. 自托管安全检查清单

在你部署公开实例前，请确认完成以下检查：

- [ ] **不要在生产前端 `.env` 中填写 `VITE_QWEATHER_API_KEY` 或 `VITE_AMAP_WEB_KEY`**（任何 `VITE_*` 变量都会被 Vite 内联进客户端 JS）。
- [ ] **服务端密钥文件权限设为 `600`**（例如 `/etc/heguang-regeo.env`，仅运行用户可读，绝不提交到 Git）。
- [ ] **Nginx 正确覆写真实客户端 IP**：在 `/api/` 块中配置 `proxy_set_header X-Real-IP $remote_addr;` 与 `proxy_set_header X-Forwarded-For $remote_addr;`，并叠加 Nginx `limit_req_zone`。
- [ ] **上游 API 控制台绑定 IP 白名单与月度/日度封顶**：在高德、腾讯位置服务、和风天气控制台限定服务器出口 IP，关闭自动超额扣费。
- [ ] **代理进程仅监听回环地址**：保持 `HOST=127.0.0.1`，禁止将 `3891` 端口直接暴露到公网防火墙。
- [ ] **提交代码前运行密钥自检**：执行 `npm run check:secrets` 确保未夹带任何凭据、私钥或内部地址。
