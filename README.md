<p align="center">
  <img src="./public/icon-192.png" width="96" height="96" alt="和光天气 Logo" />
</p>

<h1 align="center">和光天气 · Heguang Weather</h1>

<p align="center">
  <strong>观云知晴 · 四时和光</strong><br/>
  零广告、零 VIP、聚焦中国（含港澳台）的 1km 国内亚秒极速引擎与宋韵美学气象 PWA / Android 应用
</p>

<p align="center">
  <a href="https://weather.mykkai.com/">在线体验</a> ·
  <a href="#立即使用与下载安装">下载与安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#自托管与安全部署">自托管部署</a> ·
  <a href="https://k.mykkai.com/heguang/">Android 官方直下页</a> ·
  <a href="https://github.com/nasadunadu/heguang-weather/releases">Release 下载</a> ·
  <a href="./SECURITY.md">安全架构</a> ·
  <a href="./LICENSE">MIT 协议</a>
</p>

<p align="center">
  <a href="https://weather.mykkai.com/"><img src="https://img.shields.io/badge/Live%20Demo-weather.mykkai.com-2E6B5E?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/nasadunadu/heguang-weather/releases/latest"><img src="https://img.shields.io/badge/Release-v1.4.10-1D4ED8?style=flat-square" alt="Release v1.4.10" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-059669?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Zero%20Ads-Zero%20VIP-D97706?style=flat-square" alt="Zero Ads Zero VIP" />
  <img src="https://img.shields.io/badge/React%2019-TypeScript%205.8-38BDF8?style=flat-square" alt="React 19 TypeScript 5.8" />
</p>

---

## 立即使用与下载安装

1. **直接在线体验（推荐，零安装）**：访问 [https://weather.mykkai.com/](https://weather.mykkai.com/) 即可直接使用完整功能（当前版本 **`v1.4.10`**）。
2. **Android 原生 APK 直装（推荐：一加 / 小米 / OPPO / vivo / 荣耀 / 三星 / Pixel）**：
   - 优先前往官方直下页 [https://k.mykkai.com/heguang/](https://k.mykkai.com/heguang/) 下载最新 **`heguang-weather-v1.4.10-android.apk`**（页面实时读取线上 `version.json` 更新清单）；也可在 [GitHub Releases](https://github.com/nasadunadu/heguang-weather/releases/latest) 获取同名安装包。
   - **已重点适配**：一加 Ace 5 等 ColorOS 15 / Android 15 居中挖孔全屏 Edge-to-Edge 与手势条、系统侧滑返回、无 Google Play Services 依赖的国产安卓原生定位（直调系统网络定位 + 北斗/GPS）、Android 14+ 截屏直弹成品水墨分享卡直存相册，以及 **4×2 / 2×2 水墨桌面小组件**。
   - **国产机型安装提示**：微信内不支持直下 APK，请点右上角「在浏览器打开」下载；安装时若系统提示“未备案/未经安全检测”，一加/OPPO/vivo 点「仍要安装」并验证锁屏密码即可，小米若按钮变灰可临时开启**飞行模式**完成安装后再关闭。纯血鸿蒙（HarmonyOS NEXT）请直接使用下方 PWA 添加到桌面。
3. **手机 PWA 添加到桌面（全平台通用，含 iPhone & 鸿蒙）**：
   - **iPhone / iPad（Safari）**：打开 [https://weather.mykkai.com/](https://weather.mykkai.com/) → 点击底部分享按钮 → **「添加到主屏幕」**（已完成 iOS 独立桌面模式、灵动岛安全区、底部视口适配与静默定位守卫，日常打开不再反复弹定位授权框）。
   - **Android / 鸿蒙浏览器**：打开 [https://weather.mykkai.com/](https://weather.mykkai.com/) → 点击浏览器弹出的 **「安装应用」** 或菜单中的 **「添加到主屏幕」**。
4. **静态构建包直接部署**：执行 `npm run build` 生成 `dist/` 目录，托管到任意 Nginx / Cloudflare Pages / Vercel / 静态空间即可纯静态开箱运行（无需 Node.js 运行环境，免 API Key）。

---

## 核心特性

- **聚焦中国（含港澳台）1km 国内亚秒极速引擎**：P0 首屏与手动刷新单次直连国内同源代理 `/api/qweather`，一次拉齐 1km 实况、2h 分钟级降雨雷达、24h 逐时、15 天日预报、官方预警与国控 AQI（实测约 70–300ms）；**和风天气 1km 为主力，彩云天气 v2.6（HMAC-SHA256 签名）1km 自动热备无缝接力，Open-Meteo 负责 40 天趋势、沿海潮汐、历史同期与兜底**。16–40 天严格后置按需加载，绝不阻塞首屏。
- **单向权威判雨引擎**：`1km 雷达/实况 → 24h 逐时 → 15 天今天` 单向同源回写，连续有效雨带自动联动下方时段；采用 4 级确定性分级措辞（1km 实况 / 雷达短临 / 临期降雨 / 零星弱回波），同步完成毛毛雨体感校准与上方实况/下方 24h「现在」镜像对齐。
- **东方四时画境与 9 态动态天气图标**：覆盖晴、多云、阴、轻雾、小雨/暴雨、雷电、降雪、大风、星夜全态独立 SVG 动效，纯净无顶部渐变遮罩，适配适老化大字号与高对比度。
- **临期首雨主动播报与 15/40 天趋势**：自动识别未来 12h / 24h 首次降水并弹出自然中文提醒；15 天折线/柱状双视图 + 40 天温雨联动趋势（一体化曲线、近期精准预报 / 远期趋势参考 / 可能温区，不伪造远期单日精确值）。
- **楼宇级精准定位与原生级双端 PWA**：自动完成浏览器 `WGS-84 ↔ GCJ-02` 坐标纠偏，按定位精度分级展示小区/写字楼或区县名，内置全国离线区县/街道索引兜底；iOS 独立桌面模式与 Android 浏览器安装引导深度适配。
- **1080×1620 水墨分享卡**：顶栏一键生成宋韵水墨实景高清分享图，保留完整通透山水画境、单行 1km 瞬间降雨/变天提示胶囊、透明无底框 40 天趋势曲线与离线下载二维码；默认开启隐私保护仅显示区县；Android 支持零权限直存相册（MediaStore）与系统分享，Android 14+ 截屏自动弹出成品分享卡。
- **底部第 4 Tab 宋韵万年历**：单日 / 月历双视图、经典黄历（农历干支、值神冲煞、宜忌、建除、吉神方位、十二时辰吉凶等）与 **24 节气定制宋画海报**（四季工笔底图 + 行楷书法大字 + 交节时刻 / 七十二候 / 古典短诗，全卡 0px 零跳动布局）；内置**四色灵符纳福**仪式、`1080×2340` 高清灵符壁纸与 `1080×1620` 宋韵日历签。
- **Android 4×2 / 2×2 水墨桌面小组件**：零体积增重复用内置宋韵水墨场景图，支持昼夜与天气自动换肤、`4×2` 1km 瞬间降雨提示条、点击直达对应城市、前台打开同步与 60 分钟 `WorkManager` 低功耗刷新。
- **极简匿名统计与配额守护**：前端 `/api/t` 极简匿名埋点 + 底层 `/api/qweather` API 全量去重 UV 双口径统计；后端内置多层空间缓存、晴天分钟雷达省流跳过、跨重启缓存快照、每日硬熔断与飞书三档配额告警。零商业追踪、零广告、零 VIP、零账单风险。

---

## 系统架构

```mermaid
flowchart LR
    C["Web PWA / iOS Standalone / Android Capacitor 壳<br/>(含 4×2 / 2×2 桌面小组件)"] -->|静态资源 + SW 缓存| N["Nginx HTTPS"]
    C -->|40 天 / 潮汐 / 历史同期 / 兜底| OM["Open-Meteo 公开接口"]
    C -->|同源 /api/regeo /api/geo-search /api/qweather /api/t| N
    N -->|127.0.0.1:3891| P["server/regeo-proxy.mjs<br/>(零依赖 Node 代理)"]
    P -->|1km 主力：实况 / 雷达 / 逐时 / 15 天 / 预警 / AQI| QW["和风天气 1km API"]
    P -->|触顶 / 402 / 429 自动热备接力| CY["彩云天气 v2.6 HMAC 1km API"]
    P -->|WGS-84 ↔ GCJ-02 + 55m 缓存| MAP["高德 / 腾讯位置服务"]
    P -->|JSONL 双口径统计 + qw-cache.json 快照| S["极简匿名统计 / 缓存快照 / 飞书配额告警"]
```

> **两种运行模式**：
> 1. **纯静态零配置模式**：不启动后端代理也可直接使用，Open-Meteo 全球模型/40 天趋势、沿海潮汐、历史同期、空气质量与离线中国区县检索开箱即用。
> 2. **完整增强模式**：启用零依赖 `server/regeo-proxy.mjs`，API Key 仅留在服务端，自动激活国内 1km 亚秒实况/雷达、和风+彩云双 1km 接力、官方预警、国控 AQI、楼宇级精准定位与匿名统计。

---

## 快速开始

### 环境要求
- Node.js `>= 18`（推荐 Node 20 LTS）
- npm `>= 9`

### 1. 安装依赖并启动前端开发服务

```bash
git clone https://github.com/nasadunadu/heguang-weather.git
cd heguang-weather
npm install
npm run dev
```

访问 `http://localhost:5173` 即可预览（纯静态模式默认直连 Open-Meteo 公开气象接口，无需配置任何 Key）。

### 2. 类型检查、生产构建与发布前自检

```bash
npm run typecheck
npm run build
npm run verify:release   # 版本三端同步 + 类型检查 + 构建 + 代理语法 + 敏感信息扫描
```

构建产物输出在 `dist/` 目录，可直接托管于任意静态站点或 Nginx。

### 3. 本地启动同源代理（可选，启用国内 1km 实况、双源接力与楼宇定位）

```bash
cp server/.env.example server/.env
# 编辑 server/.env，按需填入你的 AMAP_KEY / TENCENT_MAP_KEY / QWEATHER_KEY / QWEATHER_HOST
# 可选：配置彩云接力凭证与飞书配额预警（环境变量或同目录 600 权限 JSON 文件，严禁入库）
set -a && source server/.env && set +a
npm run server
```

---

## 自托管与安全部署

生产环境推荐 **Nginx 静态托管 `dist/` + 反向代理 `/api/*` 到本机 `127.0.0.1:3891`**，确保所有第三方 API Key 严禁进入前端构建包。

仓库已提供可直接套用的加固模板：
- 后端环境变量模板：[server/.env.example](./server/.env.example)
- Nginx HTTPS + 安全响应头 + 限流配置：[deploy/nginx.example.conf](./deploy/nginx.example.conf)
- systemd 最小权限沙箱服务：[deploy/heguang-regeo.service.example](./deploy/heguang-regeo.service.example)
- Android 官方下载页源文件：[deploy/download-page/index.html](./deploy/download-page/index.html)（含受校验的 `version.json`）

核心安全防护要点（详见 [SECURITY.md](./SECURITY.md)）：
1. **前端零密钥**：生产构建请保持 `.env` 中的 `VITE_*` 密钥项留空。
2. **权限隔离**：服务端 `.env` / 飞书与彩云凭证 JSON 统一设为 `chmod 600`，仅服务进程可读，且严禁提交到 Git 仓库（提交前运行 `npm run check:secrets`）。
3. **反代防伪造限流**：Nginx 必须使用 `proxy_set_header X-Real-IP $remote_addr;` 覆写客户端真实 IP，防止攻击者伪造 `X-Forwarded-For` 绕过限流。
4. **上游控制台白名单**：建议在高德/腾讯/和风控制台绑定你的服务器出口 IP，并开启配额封顶。
5. **匿名统计边界**：`/api/t` 仅保存匿名随机设备 ID 与单向短哈希 IP；底层 API 去重仅保存 IP / 设备指纹短哈希，不落明文 IP 或完整 UA。

---

## 技术栈

| 模块 | 技术选型 |
| :--- | :--- |
| 前端框架 | React 19 + TypeScript 5.8 + Vite 6 |
| 样式与动效 | Tailwind CSS v4 + Motion + Lucide Icons |
| 万年历与分享 | lunar-javascript + 24 节气宋画 WebP + 行楷子集字体 + qrcode |
| 后端代理 | Node.js 原生 `http` + `fetch`（零外部依赖） |
| 离线与安装 | Service Worker + Web App Manifest + IndexedDB |
| Android 原生壳 | Capacitor 6（Android 15 Edge-to-Edge、无 GMS 原生定位、桌面小组件、截屏分享与相册直存插件） |

---

## 数据来源致谢

- 全球辅助模式与 40 天趋势/潮汐/历史同期：[Open-Meteo](https://open-meteo.com/)（ECMWF IFS/AIFS、CMA GRAPES、JMA、NOAA GFS、DWD ICON、CAMS）
- 国内 1km 格点、短临降水与国控 AQI（主力，可选）：[和风天气 QWeather](https://dev.qweather.com/)
- 国内 1km 自动热备接力（可选）：[彩云天气 Caiyun](https://www.caiyunapp.com/)
- 国内楼宇逆地理编码（可选）：[高德开放平台](https://lbs.amap.com/) / [腾讯位置服务](https://lbs.qq.com/)

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。气象数据接口使用请遵守对应上游数据提供方的服务条款（如 Open-Meteo 非商用免费条款、和风/彩云/高德/腾讯开发者协议）。
