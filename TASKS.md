# 和光天气 · 并行任务与版本认领板

> 多线程协作时，开工前更新此表，避免双线程同时修改同一核心文件导致覆盖或版本分裂。

## 当前基线状态

- **统一发布版本**：**`v1.2.4`**（Web PWA `hgtc-shell-v36` + iOS Standalone + Android `versionCode 7` 三端齐步合流）
- **自动化门禁**：GitHub Actions CI 与 `npm run verify:release` 已强制接入 `npm run check:version` + `npm run check:secrets`

## 本轮已合流任务（v1.2.1）

| 任务模块 | 负责线程 | 核心涉及文件 | 当前状态 |
| :--- | :--- | :--- | :--- |
| **Android 壳 + 观景 Tab（朝霞晚霞/沿海潮汐）+ 应用内更新提示** | `d2292194` | `android/`、`capacitor.config.ts`、`src/components/scenic/`、`CoastalTideCard.tsx`、`SunGlowBanner.tsx`、`UpdateModal.tsx`、`App.tsx` | 已完成并合流至 `v1.2.1` |
| **iOS 27 Standalone 双倍高度修复 + `default` 状态栏 + 6 机型模拟器 QA** | `0e040f07` | `index.html`、`src/App.tsx`、`src/styles/theme.css`、`work/ios-simulator-qa/sim-qa.mjs` | 已完成并通过 6/6 机型模拟验收 |
| **低湿高空悬雨(Virga) 误报下雨修复 + 雷达起雨窗口修正** | `0e040f07` | `src/services/weatherApi.ts`、`src/services/weatherEvents.ts`、`src/components/home/HomeView.tsx`、`src/components/home/MinutelyRadarCard.tsx` | 已完成并通过全量校验 |
| **投稿与公开发布文章（阮一峰周刊 / HelloGitHub / 少数派 / V2EX 等）** | `0e040f07` | 待 `v1.2.1` 三端同步上线后启动 | 待启动 |

## 后续并行开发规则

1. 新功能/修复如需多线程并行，一律使用 `git worktree add ../heguang-wt-<name> -b <branch>`，禁止双线程同改主目录 `main`。
2. 发版前必须跑通 `npm run verify:release`（含 `check:version` + `typecheck` + `build` + `check:secrets`）。
