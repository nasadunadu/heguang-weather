# 和光天气 · 单主线程收口与全域任务台账

> **治理决议**：全项目收敛至**唯一主线程（`0e040f07`）**统一负责 Web PWA、iOS Standalone 与 Android Capacitor 三端同源研发、验收与发布；历史分散线程全部作废归档，后续如需拆分并行一律由主线程指派独立 worktree 并负责回收。

## 一、当前三端统一基线（`v1.2.10` 全量对齐）

| 分发端 | 当前版本 | 线上地址 / 标识 |
| :--- | :--- | :--- |
| **Web / iOS PWA** | **`v1.2.10`** | `https://weather.mykkai.com/`（`hgtc-shell-v42`） |
| **Android 原生 APK & OTA** | **`v1.2.10`** (`versionCode 13`) | `https://k.mykkai.com/heguang/` & `version.json` |
| **ECS 后端代理** | `daily15` + `?fresh=1` | `/srv/weather-regeo/regeo-proxy.mjs` |
| **GitHub 源码与 Release** | **`v1.2.10`** | `https://github.com/nasadunadu/heguang-weather` |

## 二、已收敛并作废的历史线程清单

| 原线程 ID | 原主题 | 收敛结论 |
| :--- | :--- | :--- |
| **`b5ae8f64`** | iOS Chrome PWA 布局与首屏可读性 | ✅ 已合入 `v1.2.6`/`v1.2.7` 并随 **`v1.2.8`** 三端对齐，作废归档 |
| **`d2292194`** | Android 原生壳 / 一加 Ace 5 / 更新闭环 / 工程门禁 | ✅ 已合入主干，遗留 `captureInput: true` 中文输入法暗坑已随 **`v1.2.8`** 根治，作废归档 |
| **`0a0bed09`** | iPhone Chrome 添加桌面与误弹 Safari 引导 | ✅ 已在 `usePwaInstall.ts` / `SettingsModal.tsx` 修复，作废归档 |
| **`397c38e1`** | 钓鱼气象功能方案调研 | 🚫 已确认不做，作废归档 |

## 三、待办池

| 优先级 | 任务模块 | 当前状态 |
| :--- | :--- | :--- |
| **P2** | 公开推荐文章（阮一峰周刊 / HelloGitHub / 少数派 / V2EX 等，须用公开城市截图） | 待启动（按空哥指令触发） |
