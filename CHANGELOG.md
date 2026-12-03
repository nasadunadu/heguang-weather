# Changelog · 版本变更记录

所有 Web PWA、iOS Standalone 与 Android 客户端发布均以此文件与 `package.json` 版本号作为唯一真相源。

## [1.3.0]

### Added
- **水墨分享卡片（含 1km 瞬间降雨提示 + 透明底 40 天趋势曲线 + 离线二维码）**：
  - 全端顶栏新增「分享」按钮，支持生成 `1080×1620` 宋韵水墨实景高清分享图：保留完整通透山水画境、单行 1km 瞬间降雨/变天提示胶囊、直接叠印在下半画境上的透明无底框 40 天气温趋势与连雨发光带，以及底部约 15% 宣纸窄条与离线生成下载二维码（支持 iOS/Android 扫码智能分流）。
  - 默认开启「隐私保护：仅显示区县」，自动脱敏街道与楼宇级定位名称；支持 Android 原生零权限直存相册（`MediaStore`）与系统分享（`FileProvider`），iOS / Web 支持系统分享面板及长按保存。
- **Android 14+ 零权限截屏直弹成品分享卡**：接入系统 `DETECT_SCREEN_CAPTURE` 与 `Activity.ScreenCaptureCallback`，在主页截屏时直接弹出已生成好的水墨分享卡预览（3 秒防抖、弹窗态静默跳过、不额外产生重复相册副本）。
- **Android 原生 `4×2` / `2×2` 水墨桌面小组件**：零体积增重直接复用内置 30 张宋韵水墨场景图，支持 24dp Material You 圆角、昼夜与天气自动换肤、`4×2` 1km 瞬间降雨琥珀提示条、点击直达对应城市、前台打开瞬间同步与 60 分钟 `WorkManager` 低功耗后台刷新。

### Improved
- **PM2.5 图标化展示与清晰数字区隔**：首屏 AQI 胶囊内的 PM2.5 升级为颗粒物图标 + 圆角微型徽章 + 宽间距粗体等宽数字，彻底消除远看连成一串数字的视觉混淆。
- **适老化大字号与高对比度全面优化**：系统性放大正文、卡片、40 天趋势与底部导航栏字号（`+1.5px~2.5px`）并加深次要墨色对比度；修复日照风向卡中「气压」两字竖向折行及首页 40 天入口底条文案截断（「40DAY详情」统一改为「40天详情」）。

## [1.2.10]

### Fixed
- **紧急修复 iOS Safari / 桌面 Web App 首屏温度与图腾被背景层遮挡**：移除 `v1.2.9` 中 `HomeView.tsx` 首屏背景容器的 `transform: translate3d(0,0,0)`，彻底消除 iOS WebKit CoreAnimation 3D 合成平面盖住同级非 3D 元素（主温度、高低温、风向、AQI 胶囊、天气图腾及「今天/明天」卡片顶部 `20px`）的经典渲染 Bug，并显式将首屏 `<section>` 设为 `z-0` 隔离层（经本机真 iOS 27.2 模拟器实拍验证通过，同时完整保留 `v1.2.9` 安卓 120Hz 横滑零闪烁优化）。

## [1.2.9]

### Improved
- **添加新城市零闪烁丝滑入屏**：点击「+ 添加」或热门城市后，原地展示轻量「加载中」反馈并收起软键盘，后台静默拉齐国内 1km 实况并预解码首屏水墨背景图，同时让 `CityPager` 在抽屉背后瞬时落位、双帧渲染就绪后再平滑收起抽屉，彻底消灭“先闪假白天晴天 `17°` 再硬切夜景/阴雨”与双动画撞车；弱网兜底占位改按真实昼夜出图并隐藏假通知条与假温度。
- **根治多城左右横滑小闪烁与闪光（120Hz 高刷优化）**：
  - `WeatherAtmosphereCanvas` 新增 `paused` 暂停态：当前页与左右相邻两页保持画布常驻并先绘 1 帧静态底帧（邻页零 rAF 开销），DPR 收敛至 `1.5x` 降低 44% GPU 填充带宽，且尺寸未变时绝不重置 `canvas.width` 清屏，彻底消除划入瞬间重建画布引发的天空跳闪。
  - 移除 `WeatherChangeBanner` 残留的循环白光扫光与闪烁环；降雨/晚霞横幅在相邻页预挂就位；横滑容器内的悬浮卡与 AQI 胶囊去掉昂贵的 `backdrop-blur-md` 改为高质感半透实底，首屏背景层加独立硬件合成层与 `contain: layout style paint` 隔离。
  - `syncNativeSystemBars` 增加状态去重缓存，避免切城重复调用 `StatusBar.setOverlaysWebView` 触发 Android `WindowInsets` 脉冲重排。
  - `HomeView` 包裹 `React.memo`、`CityPager` 稳定对象引用并预解码相邻城水墨背景、`App.tsx` 回调全量 `useCallback` 稳态化。

## [1.2.8]

### Changed
- **纯国内分级极速加载引擎（亚秒刷新，零海外首屏阻塞）**：
  - **P0 首屏与刷新**（`~70–300ms`）：单次直连国内代理 `/api/qweather` 一次拉齐 1km 实况、2h 分钟级雷达、24h 逐时、15 天日预报、官方预警与国控 AQI；彻底移除首屏/刷新阶段的海外 Open-Meteo 6 模型对比、历史回测、海外 CAMS AQI 与抽屉多城快照请求，保留 Open-Meteo 仅作为代理不可用时的静默兜底。
  - **P1 16–40 天严格后置按需**：首页首屏完成空闲 1.8 秒后后台静默补齐（3 小时缓存），或切入「40天」Tab 时立即加载，绝不阻塞首屏与手动刷新。
  - 后端代理 `/api/qweather` 新增 5.5km 网格 6 小时缓存的 `daily15` 与手动刷新 2 分钟软冷底线（`?fresh=1`）。
- **聚焦中国全境（含港澳台）**：移除海外全球城市库与观景页快捷测试海滨城（自动清理历史遗留 `coast-zhoushan`/`coast-qingdao`/`coast-xiamen` 测试城，不误删用户手动搜索城市）；热门城市替换为纯中国大陆与香港、台北。
- **单一主线程收口治理**：收敛全部历史并行线程至单主线程管理（`AGENTS.md` / `TASKS.md`），三端统一齐步发版。

### Fixed
- **根治安卓端中文输入法搜索无结果**：将 `capacitor.config.ts` 的 `captureInput` 改为 `false`，恢复 Chromium WebView 原生 `InputConnection`，彻底修复三星/搜狗/Gboard 等中文输入法在「添加地区」搜索框内输入中文不触发 React 状态更新的致命 Bug。
- **修复地区搜索排序、抽屉竞态与空缓存锁死**：搜索标准城市/拼音（如 `shanghai`、`beijing`、香港、台北）时行政区划严格置顶 #1（不再被车站/楼宇 POI 挤到末尾）；`CityDrawer` 升级为 `<form>` + `onCompositionEnd` + `searchSeqRef` 防竞态，文案同步为中国含港澳台；`chinaCities.ts` 拉取失败不再永久缓存空数组，港澳台近坐标自动去重。
- **修复 iOS 桌面 Web App 定位回退到旧地点（CoreLocation 首帧旧缓存劫持）**：`requestBrowserPosition` 新增 `pos.timestamp` 新鲜度硬校验与首帧 `<250ms` 瞬回防抖（留 1.5s 等待真实当前物理位置覆盖，楼宇级新采样无条件替代瞬回旧缓存），超时兜底 `maximumAge` 从 120s 收紧至 10s。
- **修复本地过期缓存被 `getCache()` 删除导致切城失去瞬开骨架**：`cache.ts` 保留最长 7 天过期骨架供 `getStaleCache()` 瞬开复用。
- **修复 `.github/workflows/android-apk.yml` 标签推送时的 `secrets` 表达式校验报错**。

## [1.2.7]

### Fixed
- **首屏水墨画境上的文字与背景融合**：高低温、风向湿度、城市副标题等叠在实景图上的文字加深字色、改为中等字重，并加贴字柔光（深色字白色柔光 / 浅色字深色柔光），不加整块渐变遮罩。30 张场景图逐字实测最差处对比度由 2.12 提升至 4.64，30/30 达到 WCAG AA。
- **全局低对比色修正**：辅助文字 `--ink-muted` #84939e→#5f6e78（宣纸底 2.83→4.71），`--accent-jade`、`--accent-terracotta`、`--accent-plum`、`--accent-ochre` 同步加深。

## [1.2.6]

### Fixed
- **iOS 桌面 Web App（Safari / Chrome 添加到主屏幕）布局回归最原始方案**：`apple-mobile-web-app-status-bar-style` 固定为 `default`，删除全部 JS 屏高补偿（`--ios-standalone-height` / `screen.height - innerHeight`）与穿透态补丁，外壳改为纯 CSS `position: fixed; inset: 0`，底栏仅依赖 `env(safe-area-inset-bottom)`。彻底消除底栏被推出屏幕 62pt、顶部多余空白与系统渐进模糊。经本机真 iOS 27.2 Simulator（`com.apple.webapp`）iPhone SE 3 / 16 Pro / 16 Pro Max 删除重加实测 3/3 通过。

### Added
- Service Worker 冷启动立即检查更新、前台唤醒 15 秒节流检查；HTML 导航 `no-store`，支持 `SKIP_WAITING`。
- 设置页新增 iPhone 桌面 Web App「检查更新并刷新缓存」按钮与只读版本/视口诊断行。

## [1.2.5]

### Fixed
- **根治 Android 高刷屏快滑回顶后顶部城市栏与右侧设置按钮偶发消失**：将顶栏 `<header>` 移出 `overflow-y-auto` 滚动容器改为独立常驻顶栏，彻底规避 Android System WebView 142 对首块 `0..256px` 滚动瓦片的合成器丢弃 Bug；同步收敛单层滚动容器并在侧抽屉关闭时清零 `transform` 合成层（三星 S23 Ultra 10 轮极限快滑压测 10/10 通过）。
- 页首保持原版全透明天空视觉，向下滑动 `>24px` 后顶栏平滑切换为半透米白底色，城市切换与设置按钮全程随时可点。

### Changed
- **雷达短临与降雨提醒图标保持静态**：移除 `ImpendingRainBanner` 与 `MinutelyRadarCard` 上的 `animate-ping` 闪烁光环与循环扫光，视觉更克制安静。
- 固化本地真机优先验收后再推云端 OTA 的发布节奏规范（`AGENTS.md`）。

## [1.2.4]

### Changed
- **首屏雨景动画 A/B 精细分档（消除“周边 1km 在下、自己窗前没下却满屏雨丝”）**：
  - **A 档（本点位确证稳态降雨）**：实测 `precip ≥ 0.4mm` 且高湿 `RH ≥ 75%` 或当前雷达持续强回波（或 `precip ≥ 1.2mm`）时，正常播放雨景画境与雨丝动画；
  - **B 档（周边 1km 局地降雨）**：如湿度 `61%`、实测雨量微弱时，首屏保持真实云量沉静画境（不下满屏假雨丝），顶部与雷达卡改用 **`周边 1km · 附近 1km 正在下小雨 / 局地阵雨分布不均，随时可能波及`**，精准交代空间范围与局地特性。
- **首屏晚霞提醒默认关闭（按需在设置开启）**：新增 `settings.showSunGlowBanner`（默认 `false`），首屏默认清爽无打扰；摄影观景用户可在「设置」一键开启，或随时通过底栏「观景」Tab 查看。
- **全面压缩提醒与雷达卡单行字数**：所有顶部提醒副文案与雷达卡片文案严控 14~18 字以内，真机零 `...` 截断。

## [1.2.3]

### Changed
- **单向权威降雨联动引擎（1km 雷达/实况 → 24h 逐时 → 15 天今天）**：新增共享评估器 `evaluateMinutelyRainBand()` 与 `reconcileMinutelyToHourly()`，连续 ≥15 分钟有效雨带（累计 ≥0.50mm 或峰值 ≥0.25mm/5分）或已落雨实况自动回写下方 24h 对应时段并联动更新 15 天「今天」，三处完全同源不打架；不再用雨前干空气湿度误杀移入中的真实连续雨带。
- **4 级确定性分级措辞（写明来源、时间弹性与动态变化）**：
  - L1 `1km 实况`：「当前正在下小雨/中雨 · 预计 HH:mm 前后渐停，随云团移速微调」
  - L2 `雷达短临`：「X 分钟前后有中雨靠近 · 1km 雷达实时追踪，云团随时有变 · 建议备伞」
  - L3 `临期降雨`（24h 多源 `prob ≥ 80%` 或 `precip ≥ 0.8mm/h`）：「预计某时前后有小雨 · 临近以雷达回波为准」
  - L4 零星弱回波：不上顶部横幅，仅在雷达卡静默提示「周边有零星云团回波，暂未稳定落地」。
- **明确三端底层/端侧职责边界**：在 `AGENTS.md` 中固化 `src/services/` 算法唯一真相源与 Android 原生壳分工规范。

### Fixed
- 修复 `MinutelyRadarCard` 在有弱回波柱图时右上角误显示「无回波」的文案绑定问题，改按 `maxMm > 0` 如实展示峰值。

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
