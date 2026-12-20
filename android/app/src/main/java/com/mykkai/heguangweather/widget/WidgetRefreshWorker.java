package com.mykkai.heguangweather.widget;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 桌面小组件后台静默刷新 Worker：
 * - 周期 30 分钟（UPDATE 覆盖存量周期任务），仅在存在活跃小组件且联网、电量充足时执行；全部移除即取消
 * - 请求 /api/qweather 时显式携带标准移动浏览器 UA + X-Requested-With + Referer，
 *   周期任务严禁附带 fresh=1，最大化复用服务端空间网格缓存；仅 4×2 主动手刷通过 manual_fresh=true 追加 &fresh=1
 */
public class WidgetRefreshWorker extends Worker {

    private static final String PERIODIC_WORK_NAME = "heguang_widget_periodic_refresh";
    private static final String ONETIME_WORK_NAME = "heguang_widget_manual_refresh";
    private static final String KEY_MANUAL_FRESH = "manual_fresh";
    private static final String API_ORIGIN = "https://weather.mykkai.com";
    private static final String SAFE_MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135 Mobile Safari/537.36 HeguangWeather/1.3";

    public WidgetRefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static void ensurePeriodicScheduled(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(WidgetRefreshWorker.class, 30, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context.getApplicationContext())
            .enqueueUniquePeriodicWork(PERIODIC_WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, req);
    }

    public static void enqueueImmediateRefresh(Context context) {
        enqueueImmediateRefresh(context, false);
    }

    public static void enqueueImmediateRefresh(Context context, boolean manualFresh) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        Data input = new Data.Builder()
            .putBoolean(KEY_MANUAL_FRESH, manualFresh)
            .build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(WidgetRefreshWorker.class)
            .setConstraints(constraints)
            .setInputData(input)
            .build();
        WorkManager.getInstance(context.getApplicationContext())
            .enqueueUniqueWork(ONETIME_WORK_NAME, ExistingWorkPolicy.REPLACE, req);
    }

    public static void cancelAllScheduled(Context context) {
        WorkManager.getInstance(context.getApplicationContext()).cancelUniqueWork(PERIODIC_WORK_NAME);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        if (!WidgetUpdater.hasAnyActiveWidgets(ctx)) {
            cancelAllScheduled(ctx);
            return Result.success();
        }

        WidgetStore.WeatherSnapshot prev = WidgetStore.loadSnapshot(ctx);
        if (!prev.hasLive) {
            WidgetUpdater.updateAllWidgets(ctx);
            return Result.success();
        }

        HttpURLConnection conn = null;
        try {
            boolean manualFresh = getInputData().getBoolean(KEY_MANUAL_FRESH, false);
            String endpoint = String.format(
                Locale.US,
                "%s/api/qweather?lat=%.4f&lon=%.4f%s",
                API_ORIGIN,
                prev.lat,
                prev.lon,
                manualFresh ? "&fresh=1" : ""
            );
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6500);
            conn.setReadTimeout(6500);
            conn.setRequestProperty("User-Agent", SAFE_MOBILE_UA);
            conn.setRequestProperty("X-Requested-With", "HeguangWeather");
            conn.setRequestProperty("Referer", API_ORIGIN + "/");
            conn.setRequestProperty("Accept", "application/json");

            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return Result.success();
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }

            JSONObject data = new JSONObject(sb.toString());
            JSONObject obs = data.optJSONObject("obs");
            if (obs == null) {
                return Result.success();
            }

            int temp = (int) Math.round(obs.optDouble("temp", prev.temp));
            int code = obs.optInt("wmoCode", prev.code);
            String wxKey = obs.optString("wxKey", "");
            double obsPrecip = obs.optDouble("precip", 0.0);
            double obsHumidity = obs.optDouble("humidity", 75.0);
            String weatherText = shortWeatherLabel(code, wxKey, obs.optString("text", prev.weatherText));

            int tmax = prev.tmax;
            int tmin = prev.tmin;
            String sunrise = "";
            String sunset = "";
            JSONArray daily15 = data.optJSONArray("daily15");
            if (daily15 != null && daily15.length() > 0) {
                JSONObject today = daily15.optJSONObject(0);
                if (today != null) {
                    tmax = (int) Math.round(today.optDouble("tmax", tmax));
                    tmin = (int) Math.round(today.optDouble("tmin", tmin));
                    sunrise = today.optString("sunrise", sunrise);
                    sunset = today.optString("sunset", sunset);
                }
            }

            int srMin = parseHm(sunrise, 375);
            int ssMin = parseHm(sunset, 1095);
            boolean isDay = computeIsDayNow(srMin, ssMin);
            int aqiVal = prev.aqi;
            String aqiLevel = prev.aqiLevel;
            JSONObject aqiObj = data.optJSONObject("aqi");
            if (aqiObj != null && aqiObj.has("cnAqi")) {
                aqiVal = (int) Math.round(aqiObj.optDouble("cnAqi", aqiVal));
                aqiLevel = aqiLevelZh(aqiVal);
            }

            long nowMs = System.currentTimeMillis();
            String rainNotice = resolveMinutelyNotice(
                data.optJSONObject("minutely"),
                obsPrecip,
                obsHumidity,
                code,
                wxKey,
                temp,
                nowMs
            );

            // 4×2 四列逐时：首列「现在」100% 镜像 obs，后续 3 列严格过滤未来整点后取 +3h / +6h / +9h
            JSONArray nextHourly = new JSONArray();
            JSONObject nowSlot = new JSONObject();
            nowSlot.put("label", "现在");
            nowSlot.put("temp", temp);
            nowSlot.put("code", code);
            nowSlot.put("wxKey", wxKey);
            nowSlot.put("isDay", isDay);
            nextHourly.put(nowSlot);

            JSONArray hourly24 = data.optJSONArray("hourly24");
            if (hourly24 != null && hourly24.length() > 0) {
                String nowHourIso = formatBjHourPrefix(nowMs);
                List<JSONObject> strictFuture = new ArrayList<>();
                for (int i = 0; i < hourly24.length(); i++) {
                    JSONObject h = hourly24.optJSONObject(i);
                    if (h == null) continue;
                    String tStr = h.optString("time", "");
                    if (tStr.length() >= 13 && tStr.substring(0, 13).compareTo(nowHourIso) > 0) {
                        strictFuture.add(h);
                    }
                }
                int[] futureOffsets = new int[] { 2, 5, 8 };
                int lastPicked = -1;
                for (int offset : futureOffsets) {
                    if (strictFuture.isEmpty()) break;
                    int idx = Math.min(strictFuture.size() - 1, offset);
                    if (idx <= lastPicked) continue;
                    lastPicked = idx;
                    JSONObject h = strictFuture.get(idx);
                    String tStr = h.optString("time", "");
                    int hh = extractHourInt(tStr);
                    int slotMin = hh * 60;
                    JSONObject item = new JSONObject();
                    item.put("label", extractHourLabel(tStr));
                    item.put("temp", (int) Math.round(h.optDouble("temp", temp)));
                    item.put("code", h.optInt("wmoCode", code));
                    item.put("wxKey", h.optString("wxKey", ""));
                    item.put("isDay", slotMin >= srMin && slotMin < ssMin);
                    nextHourly.put(item);
                }
            }

            String[] theme = resolveSceneAndContrast(code, wxKey, isDay);

            JSONObject updated = new JSONObject();
            updated.put("cityId", prev.cityId);
            updated.put("cityName", prev.cityName);
            updated.put("fullName", prev.fullName);
            updated.put("lat", prev.lat);
            updated.put("lon", prev.lon);
            updated.put("temp", temp);
            updated.put("code", code);
            updated.put("wxKey", wxKey);
            updated.put("weatherText", weatherText);
            updated.put("isDay", isDay);
            updated.put("aqi", aqiVal);
            updated.put("aqiLevel", aqiLevel);
            updated.put("tmax", Math.max(tmax, temp));
            updated.put("tmin", Math.min(tmin, temp));
            updated.put("sceneFile", theme[0]);
            updated.put("isDarkText", "true".equals(theme[1]));
            updated.put("rainNotice", rainNotice);
            updated.put("updatedAt", nowMs);
            if (nextHourly.length() > 0) {
                updated.put("hourly", nextHourly);
            }

            WidgetStore.saveSnapshotJson(ctx, updated.toString());
            WidgetUpdater.updateAllWidgets(ctx);
        } catch (Exception ignored) {
            // 静默保留上次有效快照
        } finally {
            if (conn != null) conn.disconnect();
        }
        return Result.success();
    }

    private static Calendar getBjCalendar(long tsMs) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("GMT+8"));
        cal.setTimeInMillis(tsMs);
        return cal;
    }

    private static String formatBjHourPrefix(long tsMs) {
        Calendar cal = getBjCalendar(tsMs);
        return String.format(
            Locale.US,
            "%04d-%02d-%02dT%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
            cal.get(Calendar.HOUR_OF_DAY)
        );
    }

    private static String formatBjMinutePrefix(long tsMs) {
        Calendar cal = getBjCalendar(tsMs);
        return String.format(
            Locale.US,
            "%04d-%02d-%02dT%02d:%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE)
        );
    }

    private static boolean computeIsDayNow(int srMin, int ssMin) {
        Calendar cal = getBjCalendar(System.currentTimeMillis());
        int nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        return nowMin >= srMin && nowMin < ssMin;
    }

    private static int parseHm(String hhmm, int fallback) {
        if (hhmm == null || !hhmm.contains(":")) return fallback;
        try {
            String[] parts = hhmm.split(":");
            return Integer.parseInt(parts[0]) * 60 + Integer.parseInt(parts[1]);
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static String extractHourLabel(String iso) {
        int t = iso.indexOf('T');
        if (t >= 0 && iso.length() >= t + 3) {
            return iso.substring(t + 1, t + 3) + "时";
        }
        return "--";
    }

    private static int extractHourInt(String iso) {
        int t = iso.indexOf('T');
        if (t >= 0 && iso.length() >= t + 3) {
            try {
                return Integer.parseInt(iso.substring(t + 1, t + 3));
            } catch (Exception ignored) {}
        }
        return 12;
    }

    private static String aqiLevelZh(int aqi) {
        if (aqi <= 50) return "优";
        if (aqi <= 100) return "良";
        if (aqi <= 150) return "轻度";
        if (aqi <= 200) return "中度";
        if (aqi <= 300) return "重度";
        return "严重";
    }

    private static String shortWeatherLabel(int code, String wxKey, String fallback) {
        if ("sleet".equals(wxKey)) return "雨夹雪";
        if ("haze".equals(wxKey)) return "霾";
        if ("dust".equals(wxKey)) return "扬沙";
        if ("sandstorm".equals(wxKey)) return "沙尘暴";
        if ("hail".equals(wxKey) || code == 96) return "雷雹";
        if (code == 0 || code == 1) return "晴";
        if (code == 2) return "多云";
        if (code == 3) return "阴";
        if (code == 48) return "冻雾";
        if (code == 45) return "雾";
        if (code == 51 || code == 53 || code == 55 || code == 61) return "小雨";
        if (code == 63 || code == 81) return "中雨";
        if (code == 65) return "大雨";
        if (code == 82) return "暴雨";
        if (code == 66 || code == 67) return "冻雨";
        if (code == 80) return "阵雨";
        if (code == 95) return "雷雨";
        if (code == 99) return "强雷";
        if (code == 71 || code == 77) return "小雪";
        if (code == 73) return "中雪";
        if (code == 75 || code == 86) return "大雪";
        if (code == 85) return "阵雪";
        return fallback != null && !fallback.isEmpty() ? fallback : "多云";
    }

    private static String[] resolveSceneAndContrast(int code, String wxKey, boolean isDay) {
        boolean isSleet = "sleet".equals(wxKey);
        boolean isSnow = isSleet || (code >= 71 && code <= 77) || code == 85 || code == 86;
        boolean isRain =
            !isSleet && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code == 95 || code == 96 || code == 99);
        boolean isFog = code == 45 || code == 48 || "haze".equals(wxKey) || "dust".equals(wxKey) || "sandstorm".equals(wxKey);
        boolean isCloud = code == 2 || code == 3;
        if (!isDay) {
            return new String[] { "night-01.jpg", "false" };
        }
        if (isSnow) return new String[] { "snowy-01.jpg", "true" };
        if (isRain) return new String[] { "rainy-01.jpg", "false" };
        if (isFog) return new String[] { "foggy-01.jpg", "true" };
        if (isCloud) return new String[] { "cloudy-01.jpg", "true" };
        return new String[] { "sunny-01.jpg", "true" };
    }

    private static String formatPhasePrecipWord(int code, String wxKey, double effectivePeak, int tempC) {
        boolean heavy = effectivePeak >= 0.7;
        boolean moderate = effectivePeak >= 0.25;
        if ("sleet".equals(wxKey)) return "雨夹雪";
        if ("hail".equals(wxKey) || code == 96) return "雷雨冰雹";
        if (code == 66 || code == 67) return (heavy || code == 67) ? "强冻雨" : "冻雨";
        boolean isSnow = (code >= 71 && code <= 77) || code == 85 || code == 86 || (code <= 3 && tempC <= 0);
        if (isSnow) {
            if (code == 85 || code == 86) return (heavy || code == 86) ? "强阵雪" : "阵雪";
            if (heavy || code == 75) return "大雪";
            if (moderate || code == 73) return "中雪";
            return "小雪";
        }
        if (code <= 3 && tempC <= 2) return "雨夹雪";
        if (code >= 95) return code == 99 ? "强雷阵雨" : "雷阵雨";
        if (code >= 80 && code <= 82) {
            if (heavy || code == 82) return "强阵雨";
            if (code == 81) return "中阵雨";
            return "阵雨";
        }
        if (heavy || code == 65) return "大雨";
        if (moderate || code == 63) return "中雨";
        return "小雨";
    }

    private static String resolveMinutelyNotice(
        JSONObject minutely,
        double obsPrecip,
        double obsHumidity,
        int code,
        String wxKey,
        int tempC,
        long nowMs
    ) {
        final double ECHO_FLOOR = 0.08;
        List<Double> active = new ArrayList<>();
        boolean isRadarFresh = false;
        if (minutely != null) {
            JSONArray pts = minutely.optJSONArray("points");
            if (pts != null && pts.length() > 0) {
                String minValidPrefix = formatBjMinutePrefix(nowMs - 4 * 60_000L);
                int limit = Math.min(24, pts.length());
                for (int i = 0; i < limit; i++) {
                    JSONObject p = pts.optJSONObject(i);
                    if (p == null) continue;
                    String fx = p.optString("fxTime", "");
                    if (fx.length() >= 16 && fx.substring(0, 16).compareTo(minValidPrefix) < 0) {
                        continue;
                    }
                    active.add(Math.max(0.0, p.optDouble("precip", 0.0)));
                }
                isRadarFresh = active.size() >= 4;
            }
        }

        if (!isRadarFresh) {
            if (obsPrecip >= 0.1) {
                String word = formatPhasePrecipWord(code, wxKey, obsPrecip / 12.0, tempC);
                return "当前正在下" + word;
            }
            return "";
        }

        double maxMm = 0.0;
        double totalMm = 0.0;
        for (double v : active) {
            if (v > maxMm) maxMm = v;
            totalMm += v;
        }

        // 契约 2：新鲜零回波雷达判为 residual，不弹冲突「正在降雨」横条
        if (maxMm < ECHO_FLOOR) {
            return "";
        }

        double p0 = active.get(0);
        double p1 = active.size() > 1 ? active.get(1) : 0.0;
        boolean radarNowActive = p0 >= ECHO_FLOOR && p1 >= ECHO_FLOOR && (obsHumidity >= 68.0 || p0 >= 0.2);
        boolean isSurfaceNow = obsPrecip >= 0.1 || radarNowActive;

        int bandStart = -1;
        int bandLen = 0;
        int strongStart = -1;
        int n = active.size();
        for (int i = 0; i < n; i++) {
            if (active.get(i) >= ECHO_FLOOR) {
                int j = i;
                while (j < n && active.get(j) >= ECHO_FLOOR) j++;
                int len = j - i;
                if (len >= 3 && bandStart < 0) {
                    bandStart = i;
                    bandLen = len;
                }
                if (strongStart < 0 && len >= 2) {
                    for (int k = i; k < j - 1; k++) {
                        if (active.get(k) >= 0.20 && active.get(k + 1) >= 0.20) {
                            strongStart = k;
                            break;
                        }
                    }
                }
                i = j;
            }
        }

        boolean hasContinuousBand = bandStart >= 0 && bandLen >= 3 && (totalMm >= 0.5 || maxMm >= 0.25);
        boolean hasStrongShortBand = strongStart >= 0 && maxMm >= 0.35;
        if (!isSurfaceNow && !hasContinuousBand && !hasStrongShortBand) {
            return "";
        }

        int onsetIdx = isSurfaceNow ? 0 : (hasContinuousBand ? bandStart : strongStart);
        double onsetPeak = 0.0;
        for (int k = onsetIdx; k < Math.min(n, onsetIdx + 3); k++) {
            if (active.get(k) > onsetPeak) onsetPeak = active.get(k);
        }
        double effPeak = Math.max(onsetPeak, obsPrecip >= 0.1 ? obsPrecip / 12.0 : 0.0);
        String word = formatPhasePrecipWord(code, wxKey, effPeak, tempC);

        if (isSurfaceNow) {
            boolean steady =
                obsPrecip >= 0.4 ||
                (obsPrecip >= 0.1 && (obsHumidity >= 72.0 || p0 >= ECHO_FLOOR)) ||
                (radarNowActive && p0 >= 0.12 && p1 >= 0.10 && obsHumidity >= 72.0);
            return steady ? ("当前正在下" + word) : ("附近 1km 正在下" + word);
        }
        if (onsetIdx <= 1) return "附近 1km 正在下" + word;
        int mins = onsetIdx * 5;
        return mins >= 60 ? ("约 1 小时后有" + word) : ("约 " + mins + " 分钟后有" + word);
    }
}
