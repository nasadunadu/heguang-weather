# 和光天气（Heguang Weather）Orca 多 Worktree 协作与版本治理规范

本仓库为 **Web PWA + iOS Standalone + Android Capacitor** 三端同源仓。任何新开的 AI 线程或开发者在本目录动工前，**必须先读本文件与 `TASKS.md`**。

---

## 一、Orca「天气之子」总控统筹 + 独立 Worktree 并行 Worker 派单治理（彻底防撞车与版本分裂）

1. **总控统一收口开发与发布**：
   - 和光天气为三端同源轻量单体仓，**所有需求（气象算法、数据源、Web/iOS UI、Android 壳、签名打包与发版）统一由 Orca「天气之子」总控统筹**：负责拆分任务、派单给独立 Worker、验收结果并合入 `main`。
   - 严禁多路并行直接修改 `main` 或未经总控验收擅自发布 Web / Android / GitHub。
2. **并行开发必须隔离 `git worktree` 与分支**：
   - 所有并行 Worker 必须由总控派单，在独立 `git worktree` 与独立分支中开发并仅在本任务范围内本地提交；分支合入、冲突处理、版本发布与 worktree 回收统一由总控负责，Worker 严禁直接 commit `main` 或独立发版：
     ```bash
     git worktree add ../heguang-wt-<task> -b <branch>
     ```
3. **开工先查脏状态与台账**：
   - 动代码前先跑 `git status --short`、确认当前分支/worktree 归属并核对 `TASKS.md`，严格限定允许修改的文件清单，确保工作区归属清晰、零覆盖。

---

## 二、单一版本真相源（三端强一致）

Web PWA、iOS、Android **严禁各发各的版本号**，统一以 `package.json` 的 SemVer 为准：

| 同步点 | 对应文件 / 位置 | 要求 |
| :--- | :--- | :--- |
| **主版本号** | `package.json` → `version` | 三端唯一真相源（如 `1.4.8`） |
| **Android 壳版本** | `android/app/build.gradle` → `versionName` / `versionCode` | `versionName` 必须等于 `package.json`，每次发版 `versionCode + 1` |
| **Android 更新清单** | `deploy/download-page/version.json` → `https://k.mykkai.com/heguang/version.json` | 已从原未追踪的 `work/download-page/` 迁出入库（同目录保留下载页 `index.html`）；受 `npm run check:version` 强校验，每次发布新 APK 必须同步更新 `version`、`versionCode`、`apkUrl` 与 `notes` |
| **PWA 缓存版本** | `public/sw.js` → `CACHE_NAME` | 每次线上部署递增（如 `hgtc-shell-v56`） |
| **变更日志与标签** | `CHANGELOG.md` + Git Tag `vX.Y.Z` | 每次发布先写清三端改动再打 Tag |

---

## 三、发布门禁（禁止脏工作区上线）

1. **只从干净的 `main` 提交发布**：部署 `https://weather.mykkai.com/`、打 Android APK 或发 GitHub Release 前，`git status --short` 必须为空。
2. **发版前必须全部通过**：
   - 统一执行 `npm run verify:release`（等价于 `npm run check:version && npm run typecheck && npm run build && node --check server/regeo-proxy.mjs && npm run check:secrets`），不再手写缺漏 `check:version` 的零散命令。
   - **不走 iOS 模拟器流程**：本项目已永久废弃 iOS 模拟器验收（严禁下载/安装 iOS Simulator Runtime、启动 Simulator 或执行 `sim-qa.mjs`）；Web / iOS PWA 直接通过线上/本地浏览器与真机验证。
   - Android 改动必须确认 `npx cap sync android`、签名校验（`apksigner verify`）、真机覆盖安装不丢数据，并同步更新且核验线上 `version.json`（确保旧版 App 可自动收到弹窗一键下载更新）。
3. **先推真机验收、通过后再发云端 OTA（严禁频繁弹窗打扰用户）**：
   - 日常修改与细节打磨，**默认先构建并直接通过 ADB 覆盖安装到空哥的三星手机真机验收**（不升线上版本号、不改 `version.json`、不推 GitHub Release）。
   - **仅当空哥在真机确认通过并明确说「发布云端」后**，再统一按顺序执行：同步更新 `package.json` / `android/app/build.gradle` / `CHANGELOG.md` / `public/sw.js` / `deploy/download-page/version.json` → 运行 `npm run verify:release` 全绿 → 提交并打 `vX.Y.Z` Tag → 推送 GitHub & Release → 部署 `https://weather.mykkai.com/` → 将 `deploy/download-page/`（含 `version.json`）同步到 ECS 下载页目录，更新 `https://k.mykkai.com/heguang/version.json` 通知全体用户。

---

## 四、底层算法与端侧职责边界（防止多窗口各改一套判雨规则）

| 责任层 | 文件边界 | 归属角色 | 硬规矩 |
| :--- | :--- | :--- | :--- |
| **底层气象算法与数据一致性**（三端唯一大脑） | `src/services/`（`weatherApi.ts`、`fusionEngine.ts`、`weatherEvents.ts`、`qweatherApi.ts` 等）+ `server/regeo-proxy.mjs` | **主干算法线程独占** | 所有判雨、多源融合、短临→24h→15天回写全部在 `WeatherBundle` 生成阶段一次算定；UI 组件与端壳层严禁各写一套判雨门槛 |
| **Web / iOS PWA 表现与部署** | `index.html`、`public/sw.js`、`src/styles/theme.css`、`src/components/` | **主干 / Web-iOS 线** | 消费 `WeatherBundle`，直接通过浏览器与真机验证并线上部署（不走 iOS 模拟器） |
| **Android 原生壳与 OTA 分发** | `android/`、`capacitor.config.ts`、`src/services/nativeBridge.ts`、`UpdateModal.tsx`、`deploy/download-page/` | **Android 线**（并行时必开独立 `git worktree`） | 仅做原生桥接、签名出包、真机校验与 `version.json` 更新，不动核心气象算法 |
