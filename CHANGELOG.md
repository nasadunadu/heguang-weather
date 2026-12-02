# Changelog · 版本变更记录

所有 Web PWA、iOS Standalone 与 Android 客户端发布均以此文件与 `package.json` 版本号作为唯一真相源。

## [1.2.2]

### Fixed
- **三处降雨口径强一致与高确定性先行**：
  - 1km 分钟级雷达必须同时满足「连续 ≥2 格（≥10 分钟）有效落地雨强」且「与地面实测已落雨或 24h 逐时预报判雨交叉印证」双锁，才允许登上顶部强提醒条，彻底消除「顶部喊 10 分钟后下大雨、下方 24h 全是多云」的自相矛盾。
  - 24 小时逐时首雨横幅仅在 `precip ≥ 0.4mm/h` 或 `prob ≥ 60%` 且与下方曲线时间点对齐时展示，不再把不确定低概率降水推送到顶部诱导用户盯窗外验证。
  - 1km 雷达倒计时按真实墙钟 `nowMs` 动态推进，不卡死在缓存静态分钟数。

## [1.2.1]

### Added
- **Android 原生壳（Capacitor）与版本自动更新提示**：新增 Android 工程（`versionCode 4`）、Edge-to-Edge 状态栏/导航栏安全区适配、GitHub Actions APK 构建流及应用内新版本检测与一键下载更新弹窗（`UpdateModal`）。
- **「观景」Tab（朝霞/晚霞 + 沿海潮汐）**：新增三层云量朝霞晚霞指数预测与沿海城市潮汐曲线/赶海指南。
- **三端版本强一致治理与 6 机型 iPhone 模拟器 QA**：新增 `AGENTS.md`、`TASKS.md`、`scripts/check-version-sync.mjs`（接入 pre-commit 与 CI）及本地 6 机型 iPhone 真尺寸模拟器验收脚本。

### Fixed
- **iOS 27 Standalone 底栏裁切与顶部渐进模糊**：消除 `html/body` 与 `.mobile-full-shell` 重复叠加 `--ios-standalone-gap` 导致的 62pt 溢出；`apple-mobile-web-app-status-bar-style` 切换为 `default` 并提升旧图标顶部安全留白至 `98pt`。
- **低湿高空悬雨（Virga）误报下雨**：地面 `precip = 0` 且湿度 `< 70%` 时不再把和风 1km 格点弱回波渲染成满屏降雨；雷达播报按湿度分级滤噪，起雨强度改按起雨 15 分钟窗口判定，消除「5 分钟后下大雨 / 5 分钟后下小雨」文案自相矛盾。

---

## [1.0.0]

### Added
- 首个公开发布版：全球六大物理/AI 模型 BMA 融合 + 5 天动态纠偏、1km 格点实况与 2 小时雷达短临、临期首雨主动播报、15 天双视图 + 40 天 EC46 概率趋势。
- 东方四时画境与 9 态独立 SVG 动态天气图标，纯净无顶部渐变遮罩。
- 零依赖 Node.js 同源反代（`server/regeo-proxy.mjs`）与 Nginx 多层防爬限流安全加固。
