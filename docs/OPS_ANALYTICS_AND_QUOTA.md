# 和光天气 · 运维统计、配额告警与双源接力手册

本文档汇总和光天气生产环境的**双口径极简统计（前端埋点 + 底层 API 全量去重）、飞书配额预警、和风/彩云双 1km 引擎无缝接力、缓存策略与跨重启快照持久化**，以及数据源选型结论，供日常查数、故障排查与后续扩容决策直接查阅。

---

## 一、线上架构与 ECS 关键文件清单

- **Web / iOS PWA**：https://weather.mykkai.com/（ECS 静态目录 `/srv/weather-site/`）
- **Android 下载页与 OTA**：https://k.mykkai.com/heguang/（ECS 静态目录 `/srv/k-pages/heguang/`）；仓库受 Git 追踪的源文件为 `deploy/download-page/index.html` 与 `deploy/download-page/version.json`（原未追踪的 `work/download-page/` 已迁出入库，并由 `npm run check:version` 强校验版本号、`versionCode` 与 `apkUrl`）
- **后端代理服务**：`heguang-regeo.service`（监听 `127.0.0.1:3891`，源码 [regeo-proxy.mjs](../server/regeo-proxy.mjs)）

| ECS 文件 / 目录路径 | 权限 | 用途说明（部署升级时严禁覆盖或删除） |
| :--- | :---: | :--- |
| `/srv/weather-regeo/regeo-proxy.mjs` | `755` | 生产运行中的后端代理主程序 |
| `/srv/weather-regeo/query-stats.mjs` | `755` | 双口径统计一键汇总查询脚本（源码 [query-stats.mjs](../scripts/query-stats.mjs)） |
| `/srv/weather-regeo/feishu-alert.json` | `600` | 飞书企业自建应用机器人私有配置（复用 KONG 主通知通道，直发私信） |
| `/srv/weather-regeo/caiyun-secret.json` | `600` | 彩云天气 v2.6/v3 HMAC 签名凭证（`appKey` + `appSecret`，热读） |
| `/srv/weather-regeo/stats/` | `755` | 按月埋点 `YYYY-MM.jsonl`（前端事件 + 底层 `api_uv`）、跨重启配额 `qw-quota.json`，以及运行期持久化快照 `qw-cache.json`（`600`）与 `api-uv-state.json`（`600`） |
| `/etc/heguang-regeo.env` | `600` | 高德与和风天气环境变量（仅 root 可读） |

> `STATS_DIR` 可覆盖统计与持久化目录，默认取 `regeo-proxy.mjs` 同级 `stats/` 目录（生产即 `/srv/weather-regeo/stats/`）。

---

## 二、双口径极简统计与一键查数

统计体系由两条互不混淆的口径组成：**前端 `/api/t` 埋点口径**用于观察已接入新版本客户端的 DAU、渠道、版本与下载转化；**底层 `/api/qweather` API 去重口径**覆盖全部访问真实天气接口的设备（包括尚未升级、没有 `/api/t` 埋点的老版本安卓存量用户），用于校验真实大盘与漏统计。

### 1. 前端埋点口径（`/api/t`）
- **接口**：`GET https://weather.mykkai.com/api/t`（返回 `204 No Content`，零 Nginx 配置改动，按月追加 JSONL，单月上限 50MB，只存匿名随机设备 ID 与单向短哈希 IP）。
- **前端埋点**：[analytics.ts](../src/services/analytics.ts)（挂载于 [main.tsx](../src/main.tsx)）+ 下载页 `deploy/download-page/index.html`（原 `work/download-page/index.html` 已迁出入库）内联脚本。

| 事件名 | 触发场景 | 用途 |
| :--- | :--- | :--- |
| `dl_view` / `dl_apk_click` / `dl_web_click` / `dl_wx_copy` | 下载页浏览、点下 APK、点网页版、点复制链接 | 核算下载页流量与按钮转化率 |
| `app_dau` | 自然日首次打开（每设备每天仅报 1 次） | 精准设备级 DAU / WAU / 留存 |
| `app_open` | 每次打开会话（30 分钟节流） | 衡量用户每日打开频次 |
| `pwa_install` | 首次以桌面 standalone / `?pwa=` 打开或 `appinstalled` | 统计 iOS / Android 新增桌面安装 |

### 2. 底层 API 全量去重口径（`/api/qweather`）

由 [regeo-proxy.mjs](../server/regeo-proxy.mjs) 的 `recordApiTraffic()` 在每次合法的 `/api/qweather` 请求上实时记录（本机直连健康检查等本地请求不计入）：

- **独立 IP**：对客户端真实 IP 取 `sha256(ip)` 前 12 位短哈希，仅保存哈希，不落明文 IP。
- **设备指纹**：对 `sha256("${ip}|${user-agent}")` 取前 12 位短哈希，同一出口 IP 下可区分不同浏览器/App 终端（不落明文 UA）。
- **底层端型分类**（6 类独立集合）：`android_app`（Android WebView `; wv)` / `Capacitor` / `X-Requested-With: HeguangWeather` / `capacitor://localhost` 或 `https://localhost` 来源）、`android_web`、`ios_pwa`（Referer 含 `?pwa=` 或 `&pwa=`）、`ios_web`、`desktop`、`other`。
- **按北京时间自然日去重落盘**：每台设备指纹当日首次出现时，向当月 `YYYY-MM.jsonl` 追加一条记录：`{"day","h","e":"api_uv","ip":"<IP短哈希>","d":"<设备指纹>","p":"<端型>"}`。老版本安卓 App 没有 `/api/t` 埋点，但只要调用天气接口就会进入底层口径。
- **跨重启状态持久化**：当日 IP/设备/分端型去重集合（每个集合上限 `50000` 条哈希）在变脏后每 60 秒原子落盘到 `stats/api-uv-state.json`（`600` 权限），进程优雅退出（`SIGTERM` / `SIGINT`）时同步保存，启动时自动恢复，避免重启丢失当日 UV。
- **跨天调用总量自动归档（`api_day_summary`）**：在 `ensureQwQuotaDay()` / `ensureApiUvDay()` / 启动恢复检测到跨过北京时间自然日清零前，若前一日 `qwCalls > 0`、`caiyunCalls > 0` 或 `apiReqs > 0`，自动幂等追加一条 `{"ts","day","e":"api_day_summary","qwCalls","caiyunCalls","apiReqs"}` 到对应月份 `YYYY-MM.jsonl`，并在 `query-stats.mjs` 中汇总输出 `API请求` 与 `和风穿透`（当日实时值自动合并 `qw-quota.json` 与 `api-uv-state.json`）。
- **健康接口字段**：`/api/health` 详版（仅本机直连或携带 `X-Health-Token` 可读）返回 `apiTrafficToday: { day, reqs, uniqueIps, uniqueDevs, byPlat }`，分别表示当日北京日、总请求数、独立 IP 数、设备指纹数与 6 端型去重设备数。

### 3. `query-stats.mjs` 输出字段说明

脚本用法：`node /srv/weather-regeo/query-stats.mjs [天数，默认 7] [stats目录，默认同级 stats/]`。

日表列（从左到右）：

| 输出列 | 口径 | 含义 |
| :--- | :--- | :--- |
| `Day` | 北京时间自然日 | 统计日期 |
| `DL浏览(PV/UV)` | 前端埋点 | 下载页浏览次数 / 去重设备数 |
| `APK点(次/人)` | 前端埋点 | APK 按钮点击次数 / 去重设备数 |
| `点网页` / `PWA新增` | 前端埋点 | 点击网页版去重设备 / 新增桌面安装设备 |
| `总DAU` / `iOS桌面` / `iOS网页` / `安卓App` / `安卓网页` / `桌面` | 前端埋点 | 按 `app_dau` / `app_open` 统计的去重活跃设备及端型拆分 |
| `会话` | 前端埋点 | `app_open` 会话次数（30 分钟节流） |
| `底层IP` | 底层 API 去重 | 命中 `/api/qweather` 的独立 IP 哈希数 |
| `底层设备` | 底层 API 去重 | 命中 `/api/qweather` 的设备指纹数（`d` 字段去重） |
| `底层安卓App` | 底层 API 去重 | 端型 `p=android_app` 的去重设备指纹数（含无 `/api/t` 的老版本安卓） |
| `API请求` / `和风穿透` | 底层 API 记账 | 当日客户端 `/api/qweather` 总请求次数 / 穿透到和风（及彩云 `+Ncy`）的上游调用次数 |

区间汇总与最新一日附加输出：
- `区间去重总活跃设备(N天 · 前端埋点): X`：前端埋点口径区间去重活跃设备。
- `区间底层全量去重(N天 · API层含老版本): 独立IP X / 设备指纹 Y (底层安卓App: Z)`：底层 API 口径区间去重全量。
- `相邻日留存(前一日 -> 最新日): 留存数/前一日设备数 (百分比)`：前端埋点口径次日留存。
- `最新一日渠道(UV): ...` 与 `最新一日版本(DAU): ...`：下载页渠道与客户端版本分布。
- `最新一日底层API端型(去重设备): android_app:..., ios_pwa:..., ...`：最新一日按底层端型拆分的去重设备数。

> **对照原则**：前端埋点看“已升级用户的活跃/留存/渠道/版本”，底层 API 看“真实全部调用设备（含老版本存量安卓）”；两者差值可辅助判断老版本覆盖率与埋点漏报，但不应混用口径。

### 4. 常用运维查数命令

```bash
# 查看最近 7 天双口径设备级汇总（前端埋点 + 底层 API 去重 / 留存 / 渠道 / 版本 / 端型）
ssh -i <你的部署私钥路径> deploy@k.mykkai.com 'node /srv/weather-regeo/query-stats.mjs 7'

# 查看后端实时健康度、今日和风配额、彩云接力次数、缓存快照状态、底层 API 当日去重与缓存命中规模
ssh -i <你的部署私钥路径> deploy@k.mykkai.com 'curl -s http://127.0.0.1:3891/api/health'

# 触发一次本机回环飞书告警通路验收（仅 ECS 本机 127.0.0.1 可调用）
ssh -i <你的部署私钥路径> deploy@k.mykkai.com 'curl -s "http://127.0.0.1:3891/api/health?testAlert=1"'
```

> **APK 真实完下校验**：下载页埋点统计“点击次数”，真实下载完成量（单 IP ≥ 8MB 或按总出网流量 ÷ 单包体积折算）结合 ECS `/var/log/nginx/access.log*` 中 `/heguang/*.apk` 字节数交叉核对。

---

## 三、和风主力 + 彩云 1km 无缝接力与缓存策略

### 1. 1km 核心全拉满 + 外围对齐上游物理更新节奏（与 `server/regeo-proxy.mjs` 实况一致）

| 数据项 | 空间网格 | 缓存时长（TTL / 手动刷新软冷） | 设计理由 |
| :--- | :---: | :---: | :--- |
| **实况 `obs`** | **`0.01°` (~1.1km)** | **3 分钟**（手动刷新 30 秒软冷） | 对齐上游实况刷新节奏，敏锐跟进变温变天 |
| **2h 分钟降雨雷达 `minutely`** | **`0.01°` (~1.1km)** | 雨/潜在降雨态 **5 分钟** / 晴朗态 **12 分钟**（手动刷新 30 秒软冷；**常态全天候实拉真雷达**） | 对齐雷达原生 5 分钟扫描周期，彻底消除局地太阳雨/突发强对流漏报 |
| **24h 逐时 `hourly`** | **`0.01°` (~1.1km)** | **15 分钟**（手动刷新 2 分钟软冷） | 回归原生 1km 逐时模型街道级格点，快速捕获逐时降雨订正 |
| **15 天日预报 `daily`** | `0.15°` (~16km，市辖区级) | **3 小时**（跨北京时间零点硬失效，手动刷新 5 分钟软冷） | 紧跟气象台早/中/晚订正，跨自然日绝不滞留旧日期 |
| **官方预警 `alert`** | **`0.05°` (~5.5km)** | 有预警 **5 分钟** / 阴雨 **8 分钟** / 晴朗 **10 分钟**（手动刷新 2 分钟软冷 + `expireTime` 实时剔除） | 收回 5.5km 街道/区县级网格，突发大风/暴雨预警极速上屏、解除即下架 |
| **国控 AQI `aqi`** | `0.20°` (~22km) | **45 分钟**（手动刷新 5 分钟软冷） | 对齐国控站点发布节奏，外围共享省额 |

补充规则：
- **常态全天候实拉 1km 雷达 + 节流态按需省额**（`ecoSkipMode: "throttle_only"`）：常态（`quota.mode === "normal"`，即当日 `0 ~ 1,399` 次）**关闭晴天跳过**，全天候真实请求 `/v7/minutely/5m`（`ecoSkipEnabled: false`）；仅当当日和风穿透达到 `1,400` 次进入 `throttle` 节流态时，才在非手动刷新且同时满足 6 项极保守晴干条件（实况 `precip = 0`、`wmoCode` 0–2、云量 `< 45%`、湿度 `< 75%`、未来 3 小时逐时无 `precip ≥ 0.05` / `prob ≥ 10` / `wmoCode ≥ 51`、上次雷达无回波）时启用合成 24 格零回波护航（`ecoSkipped: true`）。累计跳过次数见健康接口 `qwMinutelyEcoSkips`。
- **节流自动翻倍（`QW_DAILY_THROTTLE_LIMIT=1400`）**：和风当日调用达 `1,400` 节流线后进入 `throttle` 模式，上述常规 TTL 统一乘以 `ttlMult = 2`，关闭手动刷新软冷底线并按需开启晴天雷达省额护航，确保富余免费额度充分花在实时体感上的同时平滑护航至 `1,550` 硬上限。
- 健康接口 `qwCachePolicy` 与 `qwCacheSizes`（`obs1km`、`min1km`、`hourly1km`、`daily16km`、`alert5km`、`aqi22km`、`caiyun1km`）会实时输出上述网格与 TTL 配置，便于线上核对。

### 2. 缓存快照持久化（`qwCacheSnapshot` v2 跨重启恢复与粒度迁移）

- **存储位置**：默认 `<regeo-proxy.mjs 所在目录>/stats/qw-cache.json`，生产即 `/srv/weather-regeo/stats/qw-cache.json`（可由 `STATS_DIR` 覆盖），文件权限 `0600`。
- **写入方式**：缓存变脏后由定时器每 60 秒（`QW_CACHE_FLUSH_INTERVAL_MS`）触发落盘；进程收到 `SIGTERM` / `SIGINT` 优雅退出时同步落盘一次。采用临时文件 `qw-cache.json.tmp` + `rename` 原子替换，文件格式为 `{"version":2,"gridDegs":{...},"savedAt":<毫秒时间戳>,"caches":{...}}`。
- **覆盖范围、粒度校验与平滑升级**：`obs`（`0.01°`，500 条）、`minutely`（`0.01°`，500 条）、`hourly`（`0.01°`，500 条）、`daily`（`0.15°`，300 条）、`alert`（`0.05°`，400 条）、`aqi`（`0.20°`，300 条）、`caiyun`（`0.01°`，300 条）；恢复时自动比对 `gridDegs` 与网格步长整除性，平滑丢弃旧版 `v1` 中粒度已变更的 `hourly`（旧 `0.03°`）与 `alert`（旧 `0.15°`）及常态下的历史 `ecoSkipped` 雷达条目，杜绝网格错位读取，同时无损保留其余同粒度有效缓存。
- **启动恢复**：服务启动、开始监听前调用 `loadQwCacheSnapshotSync()` 恢复未过期缓存；文件缺失或损坏时安全冷启，不阻塞主服务。重启后可直接命中快照，避免瞬时配额冲击和首访变慢。
- **可观测字段**：`/api/health` 详版返回 `qwCacheSnapshot: { restoredEntries, lastSavedAt, dirty }`、`qwCacheSizes`（各缓存当前条目数）与 `qwCachePolicy`，启动日志也会打印 `restoredCache` 条目数。

### 3. 双国内 1km 引擎无缝接力规则（方案 1）
- **平时（和风未达硬上限且正常）**：100% 走和风天气（保留 2h 分钟降雨曲线 + 15 天预报），**彩云 0 消耗**。
- **自动无缝接力触发条件**：
  1. 和风达每日硬上限 `QW_DAILY_HARD_LIMIT`（默认 `1,550` 次/日）且目标格点未命中和风缓存；
  2. 和风返回 `402 / 429`（自动进入 5 分钟短冷却切彩云，冷却后自愈探测）；
  3. 和风实况与逐时均请求失败或超时。
- **彩云 v2.6 接力细节**：经 `wgs84ToGcj02` 转为国内 GCJ-02 坐标，走 `v2.6` 路径 `{appKey}` + Header HMAC-SHA256 签名，单次综合请求拿回 **1km 实况 + 当下雷达雨强 + 24h 逐时 + 3 天日预报 + 预警 + 国控 AQI**（第 4~15 天自动复用已有 15 天缓存或由 Open-Meteo 补齐）；独立 `0.01°` / 10 分钟缓存 + 并发去重防限频。

### 4. 飞书三档自动预警（每日各最多 1 条）
- **预警档（1,400 次，90%）**：通知已进入节流态，缓存 TTL 自动翻倍。
- **顶格档（1,550 次，100%）**：通知和风已达日硬上限，**已自动切入彩云 1km 引擎无缝接力**，提示评估是否扩容。
- **上游限流档（和风返回 `402 / 429`）**：实时推送告警并自动切彩云接力。

---

## 四、中国 1km 实况与降雨数据源调研结论（扩容决策备查）

> 核心产品原则：**死守中国大陆 1km 实况与实时降雨精度**；不采用多个人账号轮询规避限额（同出口 IP 存在封 Key/封 IP 风险）。

| 数据源 | 免费额度 | 付费标准 | 结论与定位 |
| :--- | :--- | :--- | :--- |
| **和风天气（当前主力）** | **5 万次/月**（~1,600/天） | **¥7 / 万次**（5万~100万阶梯） | **国内 1km 性价比第一**：千人日活超额仅约 ¥1~2/天，真扩容首选直接按量付费并设预算护栏 |
| **彩云天气（当前热备）** | 一次性赠 1 万次 | **¥25 / 万次**（1 年有效）；包月 ¥2,498 起 | 免费/按量档含 1km 实况与当下雷达雨强，但无 2h 逐分钟曲线且仅 3 天日预报；适合作为热备或未来单独挂雨天雷达增强 |
| **Open-Meteo（现兜底/远期）** | 1 万次/天（限非商用） | 商用 €29/月（100 万次） | 负责 40 天趋势、潮汐、历史同期与多日补齐；无中国分钟雷达/预警/国控 AQI |
| **心知 / 墨迹 / 天擎 / 华风爱科** | 无个人 1km 免费额 | 企业包 ¥2,000/月起或项目制 | 个人/小团队门槛过高，直接排除 |
| **Apple WeatherKit / Google / 海外源** | 各有免费额 | — | 中国大陆分钟降雨缺失或不支持，不作为国内核心源 |
