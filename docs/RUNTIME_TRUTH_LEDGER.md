# 和光天气 · 底层运行真相台账（Worker 进场百行排雷索引）

> **用途**：将全仓隐形缓存、节流熔断、跨自然日对齐、单向判雨链与不变量浓缩为单页硬指标；后续 Worker 动代码前必对表，严禁凭直觉另起第二套缓存或判雨规则。

## 一、全链路缓存与失效真值表

### 1.1 服务端代理缓存与持久化账本（`server/regeo-proxy.mjs`）

| 缓存 / 账本项 | 存储介质与空间 Key 粒度 | 生效 TTL 与 `fresh=1` 软冷穿透 | 自然日失效与快照上限 |
| :--- | :--- | :--- | :--- |
| **1km 实况** `qwObsCache` | 内存 `Map` + `qw-cache.json` v2；`key1km`（`0.01°` ≈ 1.1km） | 常态 `QW_OBS_TTL_MS` **3min**（节流态 `×2`）；`fresh=1` 软冷 `QW_MANUAL_FRESH_FLOOR_MS` **30s** | 按龄淘汰；快照保鲜 `2×TTL`、上限 **500** 条（`gridDeg=0.01`） |
| **1km 雷达短临** `qwMinutelyCache` | 内存 `Map` + `qw-cache.json` v2；`key1km`（`0.01°` ≈ 1.1km） | 阴雨/高云 `QW_MIN_ACTIVE_TTL_MS` **3min**，晴朗 `QW_MIN_ECO_TTL_MS` **6min**（节流态 `×2`）；软冷 **30s**；常态下新 `obs` 呈现实质降水而命中 `>3min`（`QW_MIN_FIRST_RAIN_BREAK_AGE_MS`）旧零回波晴天雷达缓存时自动作废并联动重拉 1km 真雷达 | 常态直接作废 `ecoSkipped` 合成项；快照保鲜 `12min`、上限 **500** 条 |
| **1km 24h 逐时** `qwHourlyCache` | 内存 `Map` + `qw-cache.json` v2；`key1km`（`0.01°` ≈ 1.1km） | 常态 `QW_HOURLY_TTL_MS` **10min**（节流态 `×2`）；`fresh=1` 软冷 `QW_HOURLY_MANUAL_FRESH_FLOOR_MS` **60s** | 快照 v2 强锁 `gridDeg=0.01`（丢弃旧 v1 `0.03°`）；保鲜 `20min`、上限 **500** 条 |
| **15d 日预报** `qwDailyCache` | 内存 `Map` + `qw-cache.json` v2；`key16km`（`0.15°` ≈ 16km） | 常态 `QW_DAILY_TTL_MS` **2h**（节流态 `×2`）；`fresh=1` 软冷 `QW_DAILY_MANUAL_FRESH_FLOOR_MS` **3min** | **跨北京时间自然日分界硬失效**（`getFreshDailyCacheEntry`）；上游未翻日时 `QW_DAILY_ROLLOVER_RETRY_MS` **5min** 退避并剥离昨日；上限 **300** 条 |
| **官方突发预警** `qwAlertCache` | 内存 `Map` + `qw-cache.json` v2；`key5km`（`0.05°` ≈ 5.5km） | 有预警 `QW_ALERT_ACTIVE_TTL_MS` **3min** / 阴雨 `QW_ALERT_WET_TTL_MS` **4min** / 晴朗 `QW_ALERT_ECO_TTL_MS` **6min**（节流态 `×2`）；软冷 **60s**；仅 `parseQwAlertResponse` 校验成功的上游响应（含无活跃预警空结果）落缓存，请求抛错/非成功状态严禁写入 `[]` 负缓存（有未超 `20min` 硬过期旧有效预警则优先回退且不覆写，否则降级返 `[]` 且下次立即可重试） | 读写均经 `filterActiveAlerts` 剔除过期项；快照拒收旧 `0.15°`，硬过期与保鲜 `QW_ALERT_HARD_TTL_MS` `20min`、上限 **400** 条 |
| **国控 AQI** `qwAqiCache` | 内存 `Map` + `qw-cache.json` v2；`key22km`（`0.20°` ≈ 22km） | 常态 `QW_AQI_TTL_MS` **30min**（节流态 `×2`）；`fresh=1` 软冷 `QW_AQI_MANUAL_FRESH_FLOOR_MS` **3min** | 按龄淘汰；快照保鲜 `60min`、上限 **300** 条 |
| **彩云 1km 接力** `caiyunBundleCache` | 内存 `Map` + `qw-cache.json` v2；`key1km`（`0.01°` ≈ 1.1km，回源转 GCJ-02） | 常态 `CAIYUN_BUNDLE_TTL_MS` **10min**；`normal` 与已配彩云的 `guarded` 接力态下 `fresh=1` 触发 **30s**（`QW_MANUAL_FRESH_FLOOR_MS`）软冷穿透防连刷，`throttle` 态保持关闭 | **跨北京时间自然日分界硬失效**（`getBjDayKey` + `sanitizeDailyForDay`）；保鲜 `20min`、上限 **300** 条 |
| **楼宇逆地理** `regeoCache` | 纯内存 `Map`（不落盘）；`${tier}:${qLat.toFixed(4)},${qLon.toFixed(4)}`（≈55m × `b/s/d` 精度三档） | `CACHE_TTL_MS` **24h**；无 `fresh` 穿透 | 单 `Map` 硬顶 `MAX_CACHE_ENTRIES = 10000`（FIFO 驱逐最老键） |
| **地标 POI 搜索** `searchCache` | 纯内存 `Map`（不落盘）；`q.toLowerCase()`（`2~40` 字符） | `SEARCH_CACHE_TTL_MS` **6h**；无 `fresh` 穿透 | 单 `Map` 硬顶 `MAX_CACHE_ENTRIES = 10000` |
| **日配额账本** `qw-quota.json` | `STATS_DIR` 落盘；每 `10` 次和风穿透、告警触发或进程退出写盘 | 内存实时累计 `qwDailyCalls` / `caiyunDailyCalls` | 跨北京时间自然日分界前 `archiveDaySummarySync` 幂等归档 `api_day_summary` 后清零 |
| **底层 API UV 状态** `api-uv-state.json` | `STATS_DIR` 原子重命名落盘（`QW_CACHE_FLUSH_INTERVAL_MS` **60s** 脏刷 + 退出落盘） | 同 `IP+UA` 当日仅记 1 台独立设备，按 `API_PLAT_KEYS` 6 端分桶 | 跨北京时间自然日分界自动重置内存与快照；集合硬上限 `API_UV_MAX_SET_SIZE = 50000` |
| **月度埋点日志** `<月>.jsonl` | `STATS_DIR` 追加写；承接 `/api/t` 8 类 `TELEMETRY_EVENTS`（含脱敏 `app_crash`）、`api_uv` 与 `api_day_summary` | 请求即写（异常吞掉绝不阻塞主链路） | 按东八区自然月分文件；单文件硬上限 `STATS_MAX_FILE_BYTES = 50MB` |

### 1.2 前端存储、业务缓存与 Service Worker 壳（`src/services/`、`public/sw.js`）

| 缓存项与定位文件 | 介质与 Key 规则 | 生效 TTL 与手刷穿透 | 自然日对齐与持久化上限 |
| :--- | :--- | :--- | :--- |
| **城市主气象包** `cache.ts`、`weatherApi.ts`、`refreshPolicy.ts` | `memCache` + `localStorage`（`wgfy_cache_v1_`）；`bundle_${coordBucket}_${qw\|om}`（`0.01°`） | 鲜活 `TTL_MAIN`（`CLIENT_TTL_MAIN_MS`）**3min**；手刷 `forceRefresh=true` 跳过本地缓存并附 `&fresh=1` | `isBundleAlignedToToday` 跨北京时间自然日分界立判失效；`getStaleCache` 强制执行 `STALE_MAX_AGE_MS` **7d** 硬上限（超期或损坏读取即删）；`getCachedWeatherBundle` 经 `isValidWeatherBundle` + `realignBundleDatesToToday` 自动补齐满 40 天并重算 `stats40`，异常缓存自愈清除 |
| **Open-Meteo 16d 兜底** `weatherApi.ts` | `memCache` + `localStorage`；`wgfy_cache_v1_om_f_${bucket}` | `TTL_MAIN` **3min**；`forceRefresh` 强制穿透 | `omStaleDay` 检测 `current.time` 早于目标时区今日即强制回源 |
| **40d 次季节延伸** `weatherApi.ts` | 纯内存 `memCache`（`persist: false`，不落盘原始 51 成员大矩阵防满盘配额失败，聚合后 40 天随 `bundle_*` 持久化）；`om_ec46_${bucket}` | `TTL_LONG` **3h**（首屏空闲 `1.8s` 或切入 40d Tab 后置静默拉取） | `ecAligned` 校验 `daily.time[0] >= todayYmd` 跨自然日强制重拉；手刷触发 `ensureExtended40Days(city, true)` 同步穿透；写入内存时自动顺手清理历史遗留 `localStorage` 同名大键 |
| **沿海 3 日潮汐** `marineApi.ts` | `memCache` + `localStorage`；`wgfy_cache_v1_om_marine_v1_${bucket}` | 沿海 `TTL_MARINE_OK` **30min**；内陆无海负缓存 `TTL_MARINE_INLAND` **6h** | 未做跨自然日失效校验（详见第五节实锤暗坑） |
| **去年历史同期** `historicalApi.ts` | `localStorage` 直存；`hgtc_hist_v1_${lat}_${lon}_${startHist}_${endHist}` | **7d** 长效缓存（Open-Meteo ERA5 历史再分析） | Key 自带起止日期区间，跨自然日窗口滑动自动换键 |
| **PWA 静态应用壳** `public/sw.js` | Cache Storage `CACHE_NAME = 'hgtc-shell-v60'`（仅同源 GET 静态资源） | `/api/*`、`*/version.json` 与跨域请求直连网络永不缓存；HTML 导航 `Network-First`（`no-store`），带 hash 资源 `Cache-First` | `activate` 钩子自动清理全部非当前 `CACHE_NAME` 历史缓存桶 |
| **关注城市与主城** `cityStorage.ts`、`useAppState.ts` | 双写 `localStorage`（`hgtc_cities_v1` / `hgtc_active_city_v1`）+ IndexedDB（`hgtc_weather_db/kv`） | 永久留存；兼容旧 `wgfy_*` 键读取；`?cities=` 分享链接导入时即时覆写 | 无自然日过期；分享导出 `buildShareCitiesUrl` 过滤定位城并最多取前 **10** 座 |
| **偏好、安全区与跳过版本** `useAppState.ts`、`main.tsx`、`nativeBridge.ts`、`public/theme-init.js` | `localStorage` `hgtc_settings_v1`、`hgtc_android_insets_v1`、`hgtc_skipped_update_code_v1`、`hgtc_last_top_color_dark`、`hgtc_last_top_color_light`、`hgtc_last_scene`、`hgtc_theme_hint_seen` | 永久留存；`public/theme-init.js` 外链同步脚本（合规 `script-src 'self'` CSP，入 SW `PRECACHE_URLS`）在首帧样式前裁决 `themeMode`（`'system'\|'light'\|'dark'`，老用户无该字段自动落 `'system'` 并保留 `theme: 'xuanzhi'`）与分主题顶色实现 Zero-FOUC；安卓物理安全区在 `createRoot` 前同步注入 CSS 变量 | OTA 仅在远端 `latestCode !== skippedCode` 时自动弹窗；老用户首次因跟随系统进入深色时仅弹一次 Toast 并记录 `hgtc_theme_hint_seen` |
| **宋韵灵符祈福打卡** `useBlessingCheckIn.ts` | `localStorage` `hgtc_blessing_records_v1` | 永久持久化 | 按本地自然日键幂等落印（`markBlessed` 同日重播不覆写原记录，连签 `computeStreak` 上溯上限 **3660** 天） |
| **前端埋点去重锚** `analytics.ts` | `localStorage` `hgtc_dau_day_v1`、`hgtc_open_ts_v1`、`hgtc_pwa_installed_v1` | 会话打开间隔 `OPEN_SESSION_GAP_MS` **30min**；安装态单设备仅报 1 次 | `app_dau` 按 `getBjDayKey` 跨北京时间自然日分界每日首访上报 1 次 |

---

## 二、跳过 / 节流 / 降级锁与破锁条件表

| 锁 / 降级机制 | 代码权威位置 | 触发条件与保护行为 | 破锁 / 自动恢复条件 |
| :--- | :--- | :--- | :--- |
| **和风日配额常态** `normal` | `server/regeo-proxy.mjs` `resolveQwQuotaMode` | 当日和风穿透 `< QW_DAILY_THROTTLE_LIMIT`（**0 ~ 1399**）：`ttlMult = 1`，放行 `fresh=1` 软冷穿透，**全天候实拉 1km 真雷达** | 触达 `1400` 升级为 `throttle` |
| **和风日配额节流锁** `throttle` | `server/regeo-proxy.mjs` `resolveQwQuotaMode`、`maybeNotifyQwQuota` | 当日穿透 **1400 ~ 1549**：全网格 TTL `×2`、关闭 `fresh=1` 软冷穿透、开启晴天雷达跳过、推飞书节流提醒（每日限 1 条） | 跨北京时间自然日分界 `ensureQwQuotaDay` 归档清零回 `normal`，或调高 `QW_DAILY_THROTTLE_LIMIT` |
| **和风日配额硬熔断** `guarded` | `server/regeo-proxy.mjs` `fetchQWeatherJson`、`queryQWeatherBundle` | 当日穿透 `>= QW_DAILY_HARD_LIMIT`（默认 **1550**）：严禁新发起和风请求；优先命中既有 `qwObsCache`，未命中切彩云 1km 热备 / `qwHourlyCache` / 前端 Open-Meteo；已配彩云时允许 `fresh=1` 按 `30s/60s/3min` 最短冷却地板软冷穿透刷新彩云 1km 数据 | 跨北京时间自然日分界自动清零回 `normal` |
| **和风上游 402/429 冷却锁** | `server/regeo-proxy.mjs` `lastQwUpstreamLimitAt`、`QW_UPSTREAM_LIMIT_COOLDOWN_MS` | 上游返回 HTTP `402` 或 `429`：置 **5min** 冷却锁并推飞书告警，期间新点位直接走缓存或彩云接力 | **5min** 冷却期满后下次未命中请求自动探测恢复和风主源 |
| **彩云 v2.6 HMAC 1km 热备** | `server/regeo-proxy.mjs` `fetchCaiyunWeather`、`queryCaiyunRelay` | 未配和风、`guarded`、`5min` 上游冷却中、或和风 `obs+hourly24` 双空：经 `wgs84ToGcj02` + `v3_signature` HMAC-SHA256 拉彩云 1km，优先拼入和风 `>=7d` 日预报保 15 天长度 | 和风退出 `guarded`/冷却且实况恢复非空后自动切回和风主源 |
| **晴天雷达省额跳过锁** `ecoSkipped` | `server/regeo-proxy.mjs` `shouldSkipSunnyMinutely`、`buildEcoSkippedMinutely`、`ecoMinutelyInvalid` | 仅 `quotaMode === 'throttle'` 且非 `fresh=1` 且 6 项晴干全满足（`precip=0`、`wmoCode∈[0..2]`、`cloud<45`、`humidity<75`、近 3h `precip<0.05 && prob<10 && wmoCode<51`、前序无回波）才合成 24 格零回波并按墙钟动态续期 | ① 配额回 `normal`（内存与快照双丢弃）；② 传 `fresh=1`；③ 新实况/逐时任一指标转阴雨（`ecoMinutelyInvalid` 拦快路径并立即补拉真雷达） |
| **自动同步、唤醒与前台轮询锁** | `src/utils/refreshPolicy.ts`；`src/hooks/useAppState.ts` `fetchCityBundle`、`syncOnResume` | 非 `force` 自动请求 **45s**（`CLIENT_NON_FORCE_LOCK_MS`）内且未跨日直接复用内存包；`visibilitychange` / `pageshow` / `window.focus` 唤醒按单城独立 **30s**（`CLIENT_RESUME_COOLDOWN_MS`）冷却并共用 `2.5s` 单飞合并防双发，唤醒 **1.5s** 后静默预热过期邻城（不带 `fresh=1`）；前台可见态自适应静默轮询（雨雪/回波/预警态 **3min**、晴好常态 **10min**，切 `hidden` 立即停表，连续 **2h** 无用户交互自动休眠，不带 `fresh=1`） | 手刷 `refreshWeather(true)` 立即穿透；跨北京时间自然日分界唤醒无视 `30s` 冷却立即重拉；休眠后再次用户交互或回前台自动恢复轮询 |
| **前端手刷抢占单飞锁** | `src/hooks/useAppState.ts` `inflightMapRef`、`reqSeqByIdRef` | 同城自动请求在途 `2.5s` 内合并防并发；用户手刷（`manual=true`）触发 `upgradeToManual` 抢占新发并递增序号屏蔽旧响应，且在途手刷期间严禁被非手动轮询/自动请求打断覆盖 | 在途请求 `finally` 清理 `inflightMapRef` |
| **初雨破旧零回波雷达联动** | `server/regeo-proxy.mjs` `shouldBreakStaleDryMinutelyOnFirstRain`、`queryQWeatherBundle` | 常态（非 `throttle`）下，本轮新拉 `obs` 呈现实质降水（`precip > 0` 或雨/雪/雷/冰雹天象）且命中的旧 `minutely` 缓存为无回波晴天缓存并超 **3min**（`QW_MIN_FIRST_RAIN_BREAK_AGE_MS`）时，自动作废该旧缓存并联动重拉最新 1km 真雷达 | 重拉写入新雷达后自动恢复正常 `3min` 活跃缓存周期 |
| **静默 GPS 冷却与 iOS 防复弹锁** | `useAppState.ts` `locateCurrentPosition`；`geoApi.ts` `canAutoLocateSilently`、`requestBrowserPosition` | 冷启静默定位 **5min** 冷却、唤醒重定位 **90s** 冷却；iOS Standalone 已有保存城或曾弹窗（`hgtc_geo_auto_prompted_v1`）禁自动定位；`watchPosition` 丢弃早于 `15s` 旧点，`<250ms` 瞬回首帧留 `1.5s` 等真实新点覆盖 | 用户主动点击右上角定位按钮 `locateCurrentPosition(false)` 立即直穿并置 `iosStandaloneSessionGranted = true` |
| **逆地理精度三级防漂移锁** | `regeo-proxy.mjs:2603`；`src/services/geoApi.ts:334` | `acc <= 220m`（`b` 档）放行楼宇 AOI/POI；`220m < acc <= 900m`（`s` 档）仅匹配街道/社区；`acc > 900m`（`d` 档）锁死区县防张冠李戴 | 室外/Wi-Fi 定位精度收敛进 `<=220m` 后自动解锁楼宇级地标 |
| **服务端单飞、限流与防爬锁** | `regeo-proxy.mjs` `qwInflight`、`checkRateLimit`、`checkAntiBotAndOrigin`、`checkTelemetryOrigin` | 服务端按 `${key1km}:${fresh\|auto}` 隔离合并；单 IP 限 `RATE_LIMIT_PER_MIN` **40/min**（超限 `429`）；拦截脚本 UA 与无同源信号裸调（本机回环无代理头豁免） | 单飞 `finally` 释放；IP 滑窗过 **60s** 自动放行 |
| **Web 热更双重防死循环锁** | `src/utils/iosViewport.ts` `AUTO_REFRESH_COOLDOWN_MS`、`isReloadingForUpdate`；`src/main.tsx` | 同目标版本 `hgtc_auto_refresh_guard_v1` **120s** 内或 URL `_v` 令牌匹配禁重复自动重载；`hgtc_sw_reloaded_at` **15s** 拦 `controllerchange` 二次重载 | 远端发布更高 `buildId`/`version`/`swCache`，或设置页点 `forceRefreshWebApp` 清锁强刷 |

---

## 三、自然日 / 序列对齐与唤醒生命周期表

| 生命周期场景 | 权威函数与文件 | 对齐基准与序列约束 | 唤醒与后台自愈机制 |
| :--- | :--- | :--- | :--- |
| **15 天对齐与昨日归位** | `regeo-proxy.mjs` `sanitizeDailyForDay`；`weatherApi.ts` `realignBundleDatesToToday`；`format.ts` `getRelativeDayLabel` | 锚定 `Asia/Shanghai` 自然日（服务端 `getBjDayKey`、前端 `getTodayYmdInTz`）；过滤 `< today` 旧日，冷启旧骨架自动将严格前一日移入 `yesterday`，UI 相对日标签按真实日期差动态生成 | `visibilitychange` / `pageshow(persisted)` 发现 `!isBundleAlignedToToday(activeBundle)` 立即穿透刷新 |
| **40 天确定性 + 次季节拼接** | `fusionEngine.ts` `buildDaily40WithAnchoring`；`weatherApi.ts` `buildChinaDirectBundle`、`loadExtended40Days` | 前 1~16 天锁定最新 `daily16`，以末 2 天算 EC46 51 成员中位数温差桥接偏置（限幅 `±4°C`、按 `exp(-step/4)` 衰减）；追加段硬守 `dt > lastDetDate` 禁旧日期倒插，不足 40 天按末 5 天自均温阻尼延续 | 首屏空闲 `1.8s` 后置补齐、进入 `day40` Tab 按需补齐、手刷同步强刷 |
| **24h「现在」与严格未来整点** | `weatherApi.ts` `buildNowHourlyPoint`、`getChinaNowParts` | `hourly48[0]` 独立生成 `hourLabel: '现在'` 100% 镜像 `current`；后续槽位严格过滤 `time.slice(0,13) > nowHourIso`，严禁 `slice(1)` 把已过去整点冒充未来 | `HomeView.tsx` 每 `30s` 及前台可见时同步 `nowMs`，驱动短临起雨/渐停分钟倒计时实时递减 |
| **宋韵万年历 / 节气 / 祈福翻日** | `calendarEngine.ts` `formatLocalDateKey`、`getAlmanacDetail`；`useBlessingCheckIn.ts`；`App.tsx` | 采用本地时区日历键（禁用 `toISOString()` 防 UTC 跨日错位）；`Solar.fromYmd` 推算农历、干支、十二时辰与 `getSolarTermSpec` 24 节气宋画历头 | `useBlessingCheckIn` 每 `30s` + `visibilitychange`/`pageshow`/`focus` 校准 `todayKey`，`App.tsx` 自动将停在昨日的日历焦点推进到今日 |
| **坐标系基准统一互转** | `regeo-proxy.mjs` `wgs84ToGcj02`、`gcj02ToWgs84`；`src/services/geoApi.ts` | 城市存储、和风网格与 Open-Meteo 统一采用 **WGS-84**；高德、腾讯、彩云请求前转 **GCJ-02**，POI 搜索结果入库前逆转回 **WGS-84**，消除约 `500m` 跨格偏移 | 海外坐标 `outOfChina` 自动恒等透传，且 `inChinaBounds` 直接跳过国内和风代理零无效请求 |
| **新城预解码与多城横滑保鲜** | `useAppState.ts` `addCity`、`refreshSavedCitiesIfStale`；`App.tsx` `handleOpenCities`；`CityPager.tsx`；`CityDrawer.tsx` + `cityDrawerTemp.ts` | 新添城市先竞速 `1.2s` 拉国内实况并 `preloadImageUrl` `260ms` 预解码水墨背景图再切屏，杜绝假晴闪屏；`CityPager` 监听 `scrollend` + `110ms` 防抖并预解码左右邻城背景；`CityDrawer` 经 `resolveCityDrawerTempDisplay` 守卫实况温度（`CITY_DRAWER_LIVE_MAX_AGE_MS` **3h** 且未跨北京时间自然日才展示实时温度，过期旧快照优雅回退今日对齐预报高低温区间或 `--°`） | 首屏 `2.8s` 与唤醒 `1.5s` 后静默预热左右过期相邻城；今日 / 15天 / 40天三页统一经 `handleOpenCities` 打开 `CityDrawer` 并静默刷新前 8 座超 `3min`（`!isBundleFresh`）关注城，返回后即时切回真实实况 |
| **iOS PWA 隔夜唤醒与安卓壳联动** | `src/main.tsx`；`iosViewport.ts` `checkAndAutoRefreshWebApp`；`nativeBridge.ts` `checkForAppUpdate`、`syncNativeWidgetSnapshot`；`WidgetRefreshWorker.java` | Web 生产态首帧及唤醒（`15s` 节流）双路校验 `./version.json` 与 `swReg.update()`，失配自动清 `caches` 并替换重载；iOS Standalone 动态补偿 WebKit 视口截短缺口 | Android 原生端启动 `2.2s` 及唤醒超 `30min` 静默检查 `k.mykkai.com/heguang/version.json`；桌面小组件 WorkManager 后台周期 **30min**（`ExistingPeriodicWorkPolicy.UPDATE` 覆盖存量任务、XML `updatePeriodMillis="1800000"`，周期任务绝不带 `fresh=1`），仅 `4×2` 右上角手刷按钮经 `WidgetStore.tryAcquireManualRefresh` **2min** 防连点锁放行后通过 `manual_fresh=true` 附带 `&fresh=1`；App 每次刷新同步推送最新快照 |

---

## 四、单向权威判雨、多源融合与外部过期清理表

### 4.1 单向权威判降水与相态链（`1km 实况/雷达 → 24h 逐时 → 15d 日预报 → 40d 延伸趋势`）

| 权威层级 | 执行函数与文件 | 传导规则与保护边界 |
| :--- | :--- | :--- |
| **Tier -1 老包兼容码与 `wxKey` 契约** | `qweatherIconToWmo`、`qweatherConditionWxKey`、`caiyunSkyconToWmo`、`normalizeSnapshotCacheValue`（`server/regeo-proxy.mjs`）；`getWeatherInfo`、`resolveAtmosphere`（`src/constants/`） | `wmoCode` 100% 锁死在老客户端 `WMO_CODES` 已知集合内（和风 `304→96`、`407/457→85`、`309→51`、`313→66`，彩云 `STORM_RAIN→82`、`WIND→2`）；老表缺失的细粒度天象通过可选 `wxKey`（`sleet`/`haze`/`dust`/`sandstorm`/`hail`）与 `nightWxKey` 透传；**严禁升级 `qw-cache.json` v2 版本号**，读取无 `wxKey` 历史快照时按 `icon`/`text` 动态恢复或优雅降级 |
| **Tier -0.5 单一相态真相源** | `getPrecipPhase`、`isPrecipWmoCode`、`upgradePrecipCodeInPhase`、`formatPhasePrecipWord`（`src/constants/weather.ts`） | 优先级铁律：`wxKey` > 上游明确相态码（雪 `71..77/85..86`、冻雨 `66/67`、冰雹 `96/99`、雨 `51..65/80..82/95`） > 仅 `code <= 3` 无 `wxKey` 纯水量反推时按气温推演（`<=0.5°C` 雪、`<=2.5°C` 雨夹雪、`>2.5°C` 雨）；**零上 2°C 小雪（`code=71`）恒保雪相态**，全链路回写仅允许同相态内升降强度 |
| **Tier 0 雷达短临与 `residual` 唯一真相** | `evaluateMinutelyRainBand`（`src/services/weatherEvents.ts`） | 剔除过期点；**新鲜零回波余雨裁决（`residual`）**：当 5 分钟雷达新鲜有效（`>=4` 点）且全无有效回波（`maxMm < 0.08mm`），即便 `obs.precip >= 0.1mm` 也统一判 `isResidualPrecip=true`、`isHighConfidenceBand=false`、`stopIdx=-1`（严禁伪造次格渐停，卡片不自动展开并统一消费同源 `band.summary`）；雷达缺失或过期时保留 `obs.precip >= 0.1mm` 实况兜底；**L1/L2 高置信带**：首两格有效回波或连续 `>=3` 格 `>=0.08mm`（累计 `>=0.5mm` 或峰值 `>=0.25mm`）或连续 `>=2` 格 `>=0.2mm`（峰值 `>=0.35mm`） |
| **Tier 1 主实况与「现在」镜像** | `resolveSurfaceWeatherCode`、`buildNowHourlyPoint`（`src/services/weatherApi.ts`） | 全相态覆盖雨/雪/雨夹雪/冻雨/冰雹（实况降雪首格严禁清零 `prob`/`precip`）；上游未报降水但 `isSurfaceRainingNow` 为真时在同相态内升格；`residual` 态压平首格概率防误触 L3 蓝框 |
| **Tier 2 短临回写未来逐时** | `reconcileMinutelyToHourly`（`src/services/fusionEngine.ts`） | 高置信降水带在目标槽位同相态内回写 `idx >= 1` 未来整点代码/水量/概率；**铁律保护 `idx = 0`**：非降水态「现在」绝不被反向篡改，缺失雷达仅靠实况兜底时 `hOffset=0` 禁错推至 `+1h` |
| **Tier 3 逐时回写 15d 与 40d** | `reconcileDailyWithHourly`、`fuseDailyForecasts`、`fuseHourlyForecasts`、`buildDaily40WithAnchoring`（`fusionEngine.ts`）；`clampTodayTempBounds`（`weatherApi.ts`） | 近 3 日对齐、多模型日/时融合、Open-Meteo 兜底 `nightCode` 及 40d 第 17~40 天 EC46 水量反推全部走同相态升格（严寒零下出雪码绝不出雨码）；国内直连与备源双通道统一由 `clampTodayTempBounds` 对今日高低温与体感做实况托底封顶 |
| **Tier 4a 四级临期播报与逐时副标** | `detectImpendingRain`、`getHourlyPrecipTag`（`src/services/weatherEvents.ts`）；`HomeView.tsx`、`Hourly24Strip.tsx` | 24h 逐时与弹窗统一消费 `getHourlyPrecipTag`（`有雪/首雪`、`雨夹雪`、`冻雨`、`冰雹`、`有雨/首雨`）；`Hourly24Strip` 首格蓝框严格受 `alignedNotice` 约束不绕过 `residual`；首屏悬浮槽由 `computeHomeFloatingBanners` 严格计入 `showSunGlowBanner` 开关并封顶 **2** 条 |
| **Tier 4b 降温 / 升温 / 连雪连雨研判** | `detectAccurateCoolingEvents`、`detectUpcomingWeatherChanges`（`src/services/weatherEvents.ts`）；`Day40View.tsx`、`Day40Chart.tsx` | 40d 日历紫色降温角标统一由 `buildDay40CoolingDateSet` 消费 `stats40.coolingEvents`（废除私设阈值）；曲线降温标注 `detectKeyDropCallouts` 同序列算降幅与终点；连续有效降雪过程自动切换「连雪提醒 / 连续雨雪」 |

### 4.2 Virga 高空悬雨、午后虚报过滤与外部过期清理

| 过滤 / 清理机制 | 执行函数与文件 | 精确门槛与生效行为 |
| :--- | :--- | :--- |
| **极端干空气 Virga 悬雨降级** | `resolveSurfaceWeatherCode`（`src/services/weatherApi.ts:164-169`） | 上游实况报雨码，但同时满足 `precip <= 0 && humidity < 65 && p0 < 0.05 && p1 < 0.05` 时判定高空蒸发悬雨，按云量降级为阴/多云/晴（`cloud>=75→3`、`>=40→2`、否则 `1`） |
| **午后与近 3 日虚报假雨收敛** | `reconcileDailyWithHourly`（`src/services/fusionEngine.ts:701-740`） | 近 3 日满足覆盖（次/后日 `>=16` 格，或**今日午后剩余白天至傍晚 `>=6` 格且当前无雨且日雨量 `<1.5mm`**）且日预报报雨但逐时 `rainCount === 0`：若 `hSum < 0.35 && hMaxProb < 42` 直接收敛日预报为阴/多云（`2/3`），否则仅提亮未来最多 3 个候选整点 |
| **多模型离群压权与防平滑融合** | `computeModelCalibration`、`fuseDailyForecasts`、`fuseHourlyForecasts`（`fusionEngine.ts`） | 气温 `3*MAD` 离群压权 `×0.05` + 近 5 日递减偏差扣除 + 逆 `RMSE²` BMA；降水过模型各自起报线（抑制 AIFS 毛毛雨）后取报雨集加权 `P60`；国内 1km 逐时高权重（`0.78→0.68→0.55`）叠加 `0~6h` 实况指数锚定 |
| **气象预警双端实时过期清理** | `toBjIsoString`、`filterActiveAlerts`（`regeo-proxy.mjs`）；`WeatherAlertBanner.tsx:125` | 预警时间统一归一化为东八区偏移串；服务端入库/出库与前端渲染前**双端实时过滤** `expireTime <= now` 已解除预警，杜绝缓存期内滞留旧警报 |
| **历史示范城一次性净化** | `sanitizeLegacyDemoCities`（`src/hooks/useAppState.ts:41`） | 自动剥离历史 `coast-*` 体验城与纯旧三示范城种子并写入 `hgtc_demo_cleaned_v1`，绝不误伤 `poi-/cn-/om-` 用户手添城市 |

---

## 五、核心业务不变量清单（Invariants 1~8）与六维破坏性推演核查

| 编号 | 权威锚点（文件 · 函数 / 常量） | 绝对禁止打破的硬契约 |
| :--- | :--- | :--- |
| **Inv-1** | `weatherApi.ts` + `fusionEngine.ts` + `weatherEvents.ts` | **单一判雨大脑**：判雨、多源融合与短临→24h→15d→40d 单向回写必须在 `WeatherBundle` 生成期一次算定，UI 与壳层禁写私设判雨阈值 |
| **Inv-2** | `weatherApi.ts` `buildNowHourlyPoint`；`fusionEngine.ts` `reconcileMinutelyToHourly` | **首格「现在」镜像保护**：`hourly48[0]` 恒 100% 镜像裁决后 `current`，严禁任何回写把非雨态「现在」改雨，后续槽位严格只保留 `> nowHourIso` 未来整点 |
| **Inv-3** | `regeo-proxy.mjs` `getFreshDailyCacheEntry`；`weatherApi.ts` `isBundleAlignedToToday`；`format.ts` `getRelativeDayLabel` | **北京时间自然日硬边界**：日预报缓存、彩云缓存、配额/UV 账本及前端主包跨北京时间自然日分界立判失效并剔除昨日，相对日标签一律按真实日期差计算 |
| **Inv-4** | `fusionEngine.ts` `buildDaily40WithAnchoring`；`weatherApi.ts:487-499` | **40 天序列单调递增**：前 15/16 天恒锁定最新 `daily16`，次季节拼接与旧骨架尾巴复用必须强守 `dt > lastDetDate` 且去重，严禁过期缓存日期倒插 |
| **Inv-5** | `regeo-proxy.mjs` `resolveQwQuotaMode`、`shouldSkipSunnyMinutely`、`queryCaiyunRelay` | **零账单双保险与无感热备**：常态（`<1400`）全天候实拉真雷达；节流态（`1400~1549`）晴干跳过遇变天/手刷立破；硬上限（`>=1550`）或 `402/429` 零穿透和风并无缝切彩云 1km |
| **Inv-6** | `useAppState.ts` `fetchCityBundle`；`qweatherApi.ts`；`regeo-proxy.mjs` `allowSoftFresh` | **手刷全链路穿透**：手刷（`manual=true`）必须抢占同城非手动单飞、递增序号防旧包回盖、跳过前端缓存并带 `fresh=1`；服务端在 `normal` 与 `guarded`（彩云接力）态按 `30s/60s/3min` 最短冷却地板触发软冷穿透，`throttle` 态维持关闭保护和风余量 |
| **Inv-7** | `regeo-proxy.mjs` `loadQwCacheSnapshotSync`；`scripts/check-version-sync.mjs`；`public/sw.js` | **网格快照与六端版本强锁**：快照恢复必验 `gridDegs`（失配整表丢弃）；`package.json`/`sw.js`/`iosViewport.ts`/`nativeBridge.ts`/`build.gradle`/`version.json` 六端版本强一致，且 `/api/*` 与 `version.json` 禁入 SW 缓存 |
| **Inv-8** | `regeo-proxy.mjs` `parseQwAlertResponse`、`filterActiveAlerts`、`archiveDaySummarySync`；`WeatherAlertBanner.tsx` | **失效预警零残留、零负缓存与跨日幂等记账**：预警失败严禁写 `[]` 负缓存，双端按 `expireTime` 实时剔除已解除预警；跨自然日清零前必经 `archiveDaySummarySync` 幂等落盘 `api_day_summary` |
| **Inv-9** | `atmosphere.ts` `SCENE_CELESTIAL` / `resolveEmblemDescriptor` / `resolveHeroSurface`；`solarTermsCatalog.ts` `SOLAR_TERM_CELESTIAL`；`themeState.ts` | **双主题光学契约与零双日月硬守卫**：`resolveAtmosphere` 保持原签名与 `isDarkText` 不变以守护 Android 小组件契约；原画含日月场景（`night-01/03`、`sunny-01/08`）与秋分/冬至节气画头强锁 `celestialSuppressed` 杜绝双日月同屏；`night-01/03` 双主题统一下移 `60px` 配 17 段羽化补色；`data-theme="xuanmi"` 启用玄砚秘色令牌、`HeguangSystemBars` 原生底栏反色及系统深色下白昼桌面小组件暮青暗釉罩（`argb(170,16,26,34)`） |
| **Inv-10** | `day40ChartSafety.ts` `buildDay40XTickIndices` / `clearWeatherCachesOnly`；`AppErrorBoundary.tsx`；`CityPager.tsx`；`cache.ts` `getStaleCache` | **防白屏与缓存自愈硬守卫**：`Day40Chart` 刻度下标硬约束 `0 <= ti < days.length`；`realignBundleDatesToToday` 与 `buildChinaDirectBundle` 严禁产出 `< 40` 天短数组并同步重算 `stats40`；`getStaleCache` 硬守 **7d** 上限；`CityPager` 仅对当前城及左右相邻城（`Math.abs(idx - activeIdx) <= 1`）完整挂载 `<HomeView>`；顶层 `AppErrorBoundary` 兜底渲染异常并支持仅清天气缓存自愈（严禁删除用户城市列表与偏好）及脱敏 `app_crash` 上报 |

### 六维破坏性推演暂缓备查项（空哥明确暂不动，留存供后续按需排期）

| 推演维度 | 实锤位置（`文件:行号`） | 触发路径与表现 |
| :--- | :--- | :--- |
| **潮汐跨日与手刷滞留** | `src/services/marineApi.ts:39-43`（联动 `234`、`ScenicView.tsx:95`） | `om_marine_v1_${bucket}`（`30min` TTL）写入时固化 `dayLabel: '今天'`，读取未校验跨北京时间自然日分界，且 `ScenicView` 硬编码 `forceRefresh = false`，跨自然日后 `30min` 内或观景弹窗手刷仍将昨日潮汐表标为「今天」 |

---

## 六、三端职责边界、路由契约与一键验收门禁

### 6.1 职责边界、隔离环境变量与验收门禁

| 责任域 / 隔离参数 | 文件边界 / 环境变量名 | 硬规矩与隔离要求 |
| :--- | :--- | :--- |
| **底层气象算法与代理** | `src/services/`（除 `nativeBridge.ts`）、`server/regeo-proxy.mjs` | 主干算法独占；改动后必跑 `npm test` 与 `npm run verify:runtime` 验证网格缓存、`fresh=1` 穿透及判雨链 |
| **Web / iOS PWA 表现层** | `index.html`、`public/sw.js`、`src/styles/`、`src/components/`、`src/utils/iosViewport.ts` | 只消费 `WeatherBundle`；线上部署前同步递增 `CACHE_NAME` 与 `SW_SHELL_CACHE`，**严禁调用 iOS 模拟器** |
| **Android 原生壳与 OTA** | `android/`、`capacitor.config.ts`、`src/services/nativeBridge.ts`、`UpdateModal.tsx`、`deploy/download-page/` | 独立 `git worktree` 开发；日常先 ADB 覆盖安装真机验收，仅明确发布云端时升版本号与 `version.json` |
| **代理实例隔离环境变量** | `PORT`（`1~65535`，默认 `3891`）、`HOST`、`STATS_DIR`、`FEISHU_ALERT_FILE`、`CAIYUN_SECRET_FILE` | 本地实跑验收必须分配空闲高端口并将 `STATS_DIR` / 秘钥文件路径指入 `os.tmpdir()`，严禁污染 `3891` 与仓库目录 |
| **上游与安全环境变量** | `QWEATHER_KEY/HOST`、`QW_DAILY_THROTTLE_LIMIT/HARD_LIMIT`、`AMAP_KEY`、`TENCENT_MAP_KEY`、`ENFORCE_SAME_ORIGIN` | 密钥只放服务器 `600` 权限私有 env 文件，由 `npm run check:secrets` 门禁强扫，严禁入库或打入前端 bundle |
| **一键全链路验收门禁** | `package.json` → `npm run verify:runtime`、`npm run verify:dark-e2e`、`npm run verify:android` | `verify:runtime` 串联 `verify:release`（含 `theme-init.js`/CSP/SW 产物校验与 60 项单测）及隔离代理 L5 探针；`verify:dark-e2e` 驱动无头 Chrome 实测 E1–E6（Zero-FOUC、旧用户迁移、动态深浅翻转、三宫格切换、全站零纯白漏网块与零双日月）；`verify:android` 编译并打包 Debug APK 校验原生插件与小组件 |

### 6.2 同源后端 HTTP 路由契约速查（`server/regeo-proxy.mjs`）

| 路由端点 | 请求约束与鉴权守卫 | 响应契约与降级语义 |
| :--- | :--- | :--- |
| `GET /api/health` | 公网无 `X-Health-Token` 仅返最小 `capabilities`；本机回环或持合法 Token 返完整配额、缓存网格与 `apiTrafficToday` | `200` JSON（全接口默认带 `Cache-Control: no-store`、`nosniff`、`X-Frame-Options: DENY`；非 `GET/HEAD/OPTIONS` 返 `405`） |
| `GET /api/qweather` | `lat`、`lon` 必填（越界返 `400 invalid_coords`），可选 `fresh=1`；受 `checkRateLimit` + `checkAntiBotAndOrigin` 保护并计入 `recordApiTraffic` | `200` `{ available, cached, obs, minutely, hourly24, daily15, alerts, aqi, gridMeta }`；海外或全源熔断无缓存返 `{ available: false }` |
| `GET /api/regeo` | `lat`、`lon`、`acc`（`1~50000m`）；国内 WGS-84 自动转 GCJ-02 调腾讯/高德双引擎热备 | `200` `{ name, admin, spot, source, cached? }`；海外返 `404 outside_china`，未配地图 Key 返 `503`，上游全败返 `502` |
| `GET /api/geo-search` | `q`（`<2` 或 `>40` 字直接返空数组）；腾讯/高德 POI 坐标自动 `gcj02ToWgs84` 逆转回 WGS-84 | `200` `{ results, cached? }`（最多 `8` 条楼宇级候选） |
| `GET /api/t` | `e` 须命中 8 类 `TELEMETRY_EVENTS`（含脱敏 `app_crash`）；受 `checkTelemetryOrigin` 校验同源/Capacitor Origin 或 `X-Requested-With: HeguangWeather` | 合法返 `204 No Content` 并异步落盘月度 `.jsonl`（IP 经 `sha256` 截断脱敏）；非法来源返 `403 telemetry_forbidden` |
