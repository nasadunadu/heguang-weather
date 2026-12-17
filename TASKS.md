# 和光天气 · Orca「天气之子」统筹调度与全域任务台账

> **治理决议**：全项目采用 **Orca「天气之子」总控统筹 + 独立 `git worktree` 并行 Worker 派单开发 + 总控验收合入** 治理制，统一负责 Web PWA、iOS Standalone 与 Android Capacitor 三端同源研发、验收与发布；并行 Worker 仅在各自独立 worktree 与分支内本地提交，严禁多路并行直接修改 `main` 或擅自发版。原反重力历史主线程 `0e040f07` 已收敛并作废归档，全部研发与发布统筹已正式交接给 Orca「天气之子」。

## 一、当前三端统一基线（`v1.4.9` 全量对齐）

| 分发端 | 当前版本 | 线上地址 / 标识 |
| :--- | :--- | :--- |
| **Web / iOS PWA** | **`v1.4.9`** | `https://weather.mykkai.com/`（`hgtc-shell-v57`） |
| **Android 原生 APK & OTA** | **`v1.4.9`** (`versionCode 24`) | `https://k.mykkai.com/heguang/` & `version.json` |
| **ECS 后端代理** | `v1.4.9` 后端：高频和风 1km + 全链路刷新穿透 + 跨日硬失效 + 彩云接力 + 底层 UV 去重 | `/srv/weather-regeo/regeo-proxy.mjs`（详见 [运维手册](docs/OPS_ANALYTICS_AND_QUOTA.md)） |
| **GitHub 源码与 Release** | **`v1.4.9`** | `https://github.com/nasadunadu/heguang-weather` |

## 二、已收敛并作废的历史线程清单

| 原线程 ID | 原主题 | 收敛结论 |
| :--- | :--- | :--- |
| **`0e040f07`** | 反重力历史主线程（承接 `v1.0.0` → `v1.4.8` 全部历史研发） | ✅ 已完成历史阶段性研发与三端对齐，正式收敛并作废归档；后续统筹、派单、验收与发布已交接给 Orca「天气之子」总控 |
| **`b5ae8f64`** | iOS Chrome PWA 布局与首屏可读性 | ✅ 已合入 `v1.2.6`/`v1.2.7` 并随 **`v1.2.8`** 三端对齐，作废归档 |
| **`d2292194`** | Android 原生壳 / 一加 Ace 5 / 更新闭环 / 工程门禁 | ✅ 已合入主干，遗留 `captureInput: true` 中文输入法暗坑已随 **`v1.2.8`** 根治，作废归档 |
| **`0a0bed09`** | iPhone Chrome 添加桌面与误弹 Safari 引导 | ✅ 已在 `usePwaInstall.ts` / `SettingsModal.tsx` 修复，作废归档 |
| **`397c38e1`** | 钓鱼气象功能方案调研 | 🚫 已确认不做，作废归档 |
| **`706d14c1`** | 阿里云流量统计、极简埋点、飞书预警与数据源调研 | ✅ 已交付并交主线程合入（`72e91ec` / `a01af17` / `7872dc0` / `93c66a9` / `cbac7fb`），运维手册已归档至 [OPS_ANALYTICS_AND_QUOTA.md](docs/OPS_ANALYTICS_AND_QUOTA.md) |

## 三、待办池

| 优先级 | 任务模块 | 当前状态 |
| :--- | :--- | :--- |
| **P1** | `v1.4.8` 地基收口（流程治理文档同步、下载页与 `version.json` 入库校验、核心单测补齐、Dependabot 止噪） | 进行中（Orca「天气之子」总控派单，独立 worktree 并行执行后统一验收合入） |
| **P2** | 公开推荐文章（阮一峰周刊 / HelloGitHub / 少数派 / V2EX 等，须用公开城市截图） | 待启动（按空哥指令触发） |
