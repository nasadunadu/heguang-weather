<p align="center">
  <img src="./public/icon-192.png" width="96" height="96" alt="和光天气 Logo" />
</p>

<h1 align="center">和光天气 · Heguang Weather</h1>

<p align="center">
  <strong>观云知晴 · 四时和光</strong><br/>
  零广告、零 VIP、支持 1km 格点实况与全球六大物理+AI 气象模型融合的东方轻雅 PWA 气象应用
</p>

<p align="center">
  <a href="https://weather.mykkai.com/">在线体验</a> ·
  <a href="#立即使用与下载安装">下载与安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#自托管与安全部署">自托管部署</a> ·
  <a href="https://github.com/nasadunadu/heguang-weather/releases">Release 下载</a> ·
  <a href="./SECURITY.md">安全架构</a> ·
  <a href="./LICENSE">MIT 协议</a>
</p>

<p align="center">
  <a href="https://weather.mykkai.com/"><img src="https://img.shields.io/badge/Live%20Demo-weather.mykkai.com-2E6B5E?style=flat-square" alt="Live Demo" /></a>
  <a href="https://github.com/nasadunadu/heguang-weather/releases/latest"><img src="https://img.shields.io/badge/Release-v1.0.0-1D4ED8?style=flat-square" alt="Release v1.0.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-059669?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Zero%20Ads-Zero%20VIP-D97706?style=flat-square" alt="Zero Ads Zero VIP" />
  <img src="https://img.shields.io/badge/React%2019-TypeScript%205.8-38BDF8?style=flat-square" alt="React 19 TypeScript 5.8" />
</p>

---

## 立即使用与下载安装

1. **直接在线体验（推荐，零安装）**：访问 [https://weather.mykkai.com/](https://weather.mykkai.com/) 即可直接使用完整功能。
2. **Android 原生 APK 直装（推荐：一加 / 小米 / OPPO / vivo / 荣耀 / Pixel）**：
   - 前往 [GitHub Releases](https://github.com/nasadunadu/heguang-weather/releases/latest) 下载 `heguang-weather-v1.2.1-android.apk`。
   - **已重点适配**：一加 Ace 5（ColorOS 15 / Android 15 1.5K 120Hz 居中挖孔全屏 Edge-to-Edge 与手势条）、系统侧滑返回、无 Google Play Services 依赖的国产安卓原生定位（直调系统网络定位 + 北斗/GPS）。
   - **国产机型安装提示**：微信内不支持直下 APK，请点右上角「在浏览器打开」下载；安装时若系统提示“未备案/未经安全检测”，一加/OPPO/vivo 点「仍要安装」并验证锁屏密码即可，小米若按钮变灰可临时开启**飞行模式**完成安装后再关闭。纯血鸿蒙（HarmonyOS NEXT）请直接使用下方 PWA 添加到桌面。
3. **手机 PWA 添加到桌面（全平台通用，含 iPhone & 鸿蒙）**：
   - **iPhone / iPad（Safari）**：打开 [https://weather.mykkai.com/](https://weather.mykkai.com/) → 点击底部分享按钮 → **「添加到主屏幕」**（已完成 iOS 独立桌面模式、灵动岛安全区与底部视口适配，无顶部遮罩渐变干扰）。
   - **Android / 鸿蒙浏览器**：打开 [https://weather.mykkai.com/](https://weather.mykkai.com/) → 点击浏览器弹出的 **「安装应用」** 或菜单中的 **「添加到主屏幕」**。
4. **下载静态构建包直接部署**：前往 [GitHub Releases](https://github.com/nasadunadu/heguang-weather/releases/latest) 下载 `heguang-weather-v1.0.0-dist.tar.gz`，解压到任意 Nginx / Cloudflare Pages / Vercel / 静态空间即可纯静态开箱运行（无需 Node.js 编译，免 API Key）。

---

## 核心特性

- **东方四时画境与 9 态动态天气图标**：覆盖晴、多云、阴、轻雾、小雨/暴雨、雷电、降雪、大风、星夜全态独立 SVG 动效，纯净无顶部渐变遮罩。

- **六大权威模型融合 + 5 天实况动态纠偏**：并行拉取 `ECMWF IFS`、`ECMWF AIFS`、`CMA GRAPES`、`JMA`、`NOAA GFS`、`DWD ICON`，基于贝叶斯模型平均（BMA）结合近 5 日 Previous-Runs 实况偏差动态调权，并自动完成日预报与逐小时降水一致性校验。
- **1km 格点实况与 2 小时雷达短临**（接入和风天气后端代理时自动激活）：1km 实时气象锚定、5 分钟粒度降雨雷达、官方灾害预警与国控空气质量（CN AQI）。
- **临期首雨主动播报**：自动识别未来 12h / 24h 内首次降水时间，首屏弹出自然中文提醒（如「预计今晚 12 点开始下小雨」），点击直达对应逐时节点。
- **15 天折线/柱状双视图 + 40 天 EC46 概率趋势**：1–16 天确定性精报 + 17–40 天集合概率区间，不伪造单日精确值，透明呈现冷暖与降雨窗口。
- **楼宇级精准定位**：自动完成浏览器 `WGS-84 ↔ GCJ-02` 坐标纠偏，按定位精度分级展示小区/写字楼或区县名，内置全国离线区县/街道索引兜底。
- **原生级双端 PWA 体验**：针对 iOS 独立桌面 App 深度适配刘海/灵动岛与底部安全区；针对 Android 自动识别浏览器环境，支持 `beforeinstallprompt` 一键安装及主流国产机型分品牌指引。
- **零追踪、零广告、零账单风险**：无商业埋点，后端代理内置多层空间网格缓存、晴朗态省额节流与每日硬熔断机制。

---

## 系统架构

```mermaid
flowchart LR
    U["用户浏览器 / iOS & Android PWA"] -->|静态资源 + SW 缓存| N["Nginx HTTPS"]
    U -->|全球 6 大数值模型 / CAMS AQI| OM["Open-Meteo 公开接口"]
    U -->|同源 /api/regeo /api/geo-search /api/qweather| N
    N -->|127.0.0.1:3891| P["server/regeo-proxy.mjs<br/>(零依赖 Node 代理)"]
    P -->|空间缓存 + 限流 + 每日硬熔断| QW["和风天气 1km API"]
    P -->|WGS-84 ↔ GCJ-02 + 55m 缓存| MAP["高德 / 腾讯位置服务"]
```

> **两种运行模式**：
> 1. **纯静态零配置模式**：不启动后端代理也可直接使用，全球 6 大气象模型、40 天趋势、空气质量与离线中国区县检索开箱即用。
> 2. **完整增强模式**：启用零依赖 `server/regeo-proxy.mjs`，API Key 仅留在服务端，自动激活国内 1km 实况/雷达、官方预警、国控 AQI 与楼宇级精准定位。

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

### 2. 类型检查与生产构建

```bash
npm run typecheck
npm run build
```

产物输出在 `dist/` 目录，可直接托管于任意静态站点或 Nginx。

### 3. 本地启动同源代理（可选，启用国内 1km 实况与楼宇定位）

```bash
cp server/.env.example server/.env
# 编辑 server/.env，按需填入你的 AMAP_KEY / TENCENT_MAP_KEY / QWEATHER_KEY / QWEATHER_HOST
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

核心安全防护要点（详见 [SECURITY.md](./SECURITY.md)）：
1. **前端零密钥**：生产构建请保持 `.env` 中的 `VITE_*` 密钥项留空。
2. **权限隔离**：服务端 `.env` 设为 `chmod 600`，仅服务进程可读。
3. **反代防伪造限流**：Nginx 必须使用 `proxy_set_header X-Real-IP $remote_addr;` 覆写客户端真实 IP，防止攻击者伪造 `X-Forwarded-For` 绕过限流。
4. **上游控制台白名单**：建议在高德/腾讯/和风控制台绑定你的服务器出口 IP，并开启配额封顶。

---

## 技术栈

| 模块 | 技术选型 |
| :--- | :--- |
| 前端框架 | React 19 + TypeScript 5.8 + Vite 6 |
| 样式与动效 | Tailwind CSS v4 + Motion + Lucide Icons |
| 后端代理 | Node.js 原生 `http` + `fetch`（零外部依赖） |
| 离线与安装 | Service Worker + Web App Manifest + IndexedDB |
| Android 原生壳 | Capacitor 6（Android 15 Edge-to-Edge + 无 GMS 原生定位插件） |

---

## 数据来源致谢

- 全球数值模式与空气质量：[Open-Meteo](https://open-meteo.com/)（ECMWF IFS/AIFS、CMA GRAPES、JMA、NOAA GFS、DWD ICON、CAMS）
- 国内 1km 格点与短临降水（可选）：[和风天气 QWeather](https://dev.qweather.com/)
- 国内楼宇逆地理编码（可选）：[高德开放平台](https://lbs.amap.com/) / [腾讯位置服务](https://lbs.qq.com/)

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。气象数据接口使用请遵守对应上游数据提供方的服务条款（如 Open-Meteo 非商用免费条款、和风/高德开发者协议）。
