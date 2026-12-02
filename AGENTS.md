# 和光天气（Heguang Weather）多窗口协作与版本治理规范

本仓库为 **Web PWA + iOS Standalone + Android Capacitor** 三端同源仓。任何新开的 AI 线程或开发者在本目录动工前，**必须先读本文件与 `TASKS.md`**。

---

## 一、防撞车铁律（多窗口并行开发必守）

1. **禁止双线程同改主目录 `main`**：
   - 仓库主目录（`main`）仅用于**单线程顺序开发、合入验收与正式发布**。
   - 如需与另一条线程并行开发（例如一边修 iOS、一边做 Android），**必须使用独立 `git worktree` 与独立分支**：
     ```bash
     git worktree add ../heguang-wt-ios -b fix/ios-layout
     git worktree add ../heguang-wt-android -b feat/android-updater
     ```
2. **开工先查脏状态与任务认领**：
   - 动代码前必须先跑 `git status --short`，若发现主目录已有未提交改动且不属于本线程，**禁止直接覆盖或混入提交**，先核对 `TASKS.md`。
   - 修改共享高频文件（`src/App.tsx`、`src/styles/theme.css`、`src/components/home/HomeView.tsx`、`src/services/weatherApi.ts`）前，先在 `TASKS.md` 标明归属。

---

## 二、单一版本真相源（三端强一致）

Web PWA、iOS、Android **严禁各发各的版本号**，统一以 `package.json` 的 SemVer 为准：

| 同步点 | 对应文件 / 位置 | 要求 |
| :--- | :--- | :--- |
| **主版本号** | `package.json` → `version` | 三端唯一真相源（如 `1.2.0`） |
| **Android 壳版本** | `android/app/build.gradle` → `versionName` / `versionCode` | `versionName` 必须等于 `package.json`，每次发版 `versionCode + 1` |
| **Android 更新清单** | `work/download-page/version.json` → `https://k.mykkai.com/heguang/version.json` | 每次发布新 APK 必须同步更新 `version`、`versionCode`、`apkUrl` 与 `notes` |
| **PWA 缓存版本** | `public/sw.js` → `CACHE_NAME` | 每次线上部署递增（如 `hgtc-shell-v33`） |
| **变更日志与标签** | `CHANGELOG.md` + Git Tag `vX.Y.Z` | 每次发布先写清三端改动再打 Tag |

---

## 三、发布门禁（禁止脏工作区上线）

1. **只从干净的 `main` 提交发布**：部署 `https://weather.mykkai.com/`、打 Android APK 或发 GitHub Release 前，`git status --short` 必须为空。
2. **发版前必须全部通过**：
   - `npm run typecheck && npm run build && node --check server/regeo-proxy.mjs && npm run check:secrets`
   - iOS 布局改动必须跑完 `node work/ios-simulator-qa/sim-qa.mjs`（6 机型全 PASS）
   - Android 改动必须确认 `npx cap sync android`、签名校验（`apksigner verify`）、真机覆盖安装不丢数据，并同步更新且核验线上 `version.json`（确保旧版 App 可自动收到弹窗一键下载更新）
3. **先推真机验收、通过后再发云端 OTA（严禁频繁弹窗打扰用户）**：
   - 日常修改与细节打磨，**默认先构建并直接通过 ADB 覆盖安装到空哥的三星手机真机验收**（不升线上版本号、不改 `version.json`、不推 GitHub Release）。
   - **仅当空哥在真机确认通过并发出「发布云端」指令后**，再统一按顺序执行：更新 `package.json` / `build.gradle` / `CHANGELOG.md` / `public/sw.js` → 提交并打 `vX.Y.Z` Tag → 推送 GitHub & Release → 部署 `https://weather.mykkai.com/` → 更新 `https://k.mykkai.com/heguang/version.json` 通知全体用户。

---

## 四、底层算法与端侧职责边界（防止多窗口各改一套判雨规则）

| 责任层 | 文件边界 | 归属角色 | 硬规矩 |
| :--- | :--- | :--- | :--- |
| **底层气象算法与数据一致性**（三端唯一大脑） | `src/services/`（`weatherApi.ts`、`fusionEngine.ts`、`weatherEvents.ts`、`qweatherApi.ts` 等）+ `server/regeo-proxy.mjs` | **主干算法线程独占** | 所有判雨、多源融合、短临→24h→15天回写全部在 `WeatherBundle` 生成阶段一次算定；UI 组件与端壳层严禁各写一套判雨门槛 |
| **Web / iOS PWA 表现与模拟验收** | `index.html`、`public/sw.js`、`src/styles/theme.css`、`src/components/`、`work/ios-simulator-qa/` | **主干 / Web-iOS 线** | 消费 `WeatherBundle`，负责 6 机型 iPhone 模拟器验收与线上部署 |
| **Android 原生壳与 OTA 分发** | `android/`、`capacitor.config.ts`、`src/services/nativeBridge.ts`、`UpdateModal.tsx`、`work/download-page/` | **Android 线**（并行时必开独立 `git worktree`） | 仅做原生桥接、签名出包、真机校验与 `version.json` 更新，不动核心气象算法 |
