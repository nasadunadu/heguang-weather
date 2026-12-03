package com.mykkai.heguangweather.widget;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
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
import java.util.Calendar;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 桌面小组件后台静默刷新 Worker：
 * - 周期 60 分钟，仅在存在活跃小组件且联网、电量充足时执行；全部移除即取消
 * - 请求 /api/qweather 时显式携带标准移动浏览器 UA + X-Requested-With + Referer，
 *   合规通过服务端反爬校验，不传 fresh=1，最大化复用服务端 10-30 分钟空间网格缓存
 */
public class WidgetRefreshWorker extends Worker {

    private static final String PERIODIC_WORK_NAME = "heguang_widget_periodic_refresh";
    private static final String ONETIME_WORK_NAME = "heguang_widget_manual_refresh";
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
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(WidgetRefreshWorker.class, 60, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context.getApplicationContext())
            .enqueueUniquePeriodicWork(PERIODIC_WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    public static void enqueueImmediateRefresh(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(WidgetRefreshWorker.class)
            .setConstraints(constraints)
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
            String endpoint = String.format(
                Locale.US,
                "%s/api/qweather?lat=%.4f&lon=%.4f",
                API_ORIGIN,
                prev.lat,
                prev.lon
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
            double obsPrecip = obs.optDouble("precip", 0.0);
            String weatherText = shortWeatherLabel(code, obs.optString("text", prev.weatherText));

            int tmax = prev.tmax;
            int tmin = prev.tmin;
            String sunrise = "06:15";
            String sunset = "18:15";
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

            boolean isDay = computeIsDay(sunrise, sunset);
            int aqiVal = prev.aqi;
            String aqiLevel = prev.aqiLevel;
            JSONObject aqiObj = data.optJSONObject("aqi");
            if (aqiObj != null && aqiObj.has("cnAqi")) {
                aqiVal = (int) Math.round(aqiObj.optDouble("cnAqi", aqiVal));
                aqiLevel = aqiLevelZh(aqiVal);
            }

            String rainNotice = resolveMinutelyNotice(data.optJSONObject("minutely"), obsPrecip);

            JSONArray nextHourly = new JSONArray();
            JSONArray hourly24 = data.optJSONArray("hourly24");
            if (hourly24 != null && hourly24.length() > 0) {
                int[] offsets = new int[] { 0, 3, 6, 9 };
                for (int k = 0; k < offsets.length; k++) {
                    int idx = Math.min(hourly24.length() - 1, offsets[k]);
                    JSONObject h = hourly24.optJSONObject(idx);
                    if (h == null) continue;
                    String tStr = h.optString("time", "");
                    String label = k == 0 ? "现在" : extractHourLabel(tStr);
                    int hh = extractHourInt(tStr);
                    JSONObject item = new JSONObject();
                    item.put("label", label);
                    item.put("temp", (int) Math.round(h.optDouble("temp", temp)));
                    item.put("code", h.optInt("wmoCode", code));
                    item.put("isDay", hh >= 6 && hh < 19);
                    nextHourly.put(item);
                }
            }

            String[] theme = resolveSceneAndContrast(code, isDay);

            JSONObject updated = new JSONObject();
            updated.put("cityId", prev.cityId);
            updated.put("cityName", prev.cityName);
            updated.put("fullName", prev.fullName);
            updated.put("lat", prev.lat);
            updated.put("lon", prev.lon);
            updated.put("temp", temp);
            updated.put("code", code);
            updated.put("weatherText", weatherText);
            updated.put("isDay", isDay);
            updated.put("aqi", aqiVal);
            updated.put("aqiLevel", aqiLevel);
            updated.put("tmax", Math.max(tmax, temp));
            updated.put("tmin", Math.min(tmin, temp));
            updated.put("sceneFile", theme[0]);
            updated.put("isDarkText", "true".equals(theme[1]));
            updated.put("rainNotice", rainNotice);
            updated.put("updatedAt", System.currentTimeMillis());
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

    private static boolean computeIsDay(String sunrise, String sunset) {
        Calendar cal = Calendar.getInstance();
        int nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        int sr = parseHm(sunrise, 375);
        int ss = parseHm(sunset, 1095);
        return nowMin >= sr && nowMin <= ss;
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

    private static String shortWeatherLabel(int code, String fallback) {
        if (code == 0 || code == 1) return "晴";
        if (code == 2) return "多云";
        if (code == 3) return "阴";
        if (code == 45 || code == 48) return "有雾";
        if (code == 51 || code == 53 || code == 55 || code == 61) return "小雨";
        if (code == 63 || code == 81) return "中雨";
        if (code == 65 || code == 82) return "大雨";
        if (code == 80) return "阵雨";
        if (code == 95 || code == 96 || code == 99) return "雷雨";
        if (code >= 71 && code <= 86) return "降雪";
        return fallback != null && !fallback.isEmpty() ? fallback : "多云";
    }

    private static String[] resolveSceneAndContrast(int code, boolean isDay) {
        boolean isRain =
            (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code == 95 || code == 96 || code == 99;
        boolean isSnow = (code >= 71 && code <= 77) || code == 85 || code == 86;
        boolean isFog = code == 45 || code == 48;
        boolean isCloud = code == 2 || code == 3;
        if (!isDay) {
            return new String[] { "night-01.jpg", "false" };
        }
        if (isRain) return new String[] { "rainy-01.jpg", "false" };
        if (isSnow) return new String[] { "snowy-01.jpg", "true" };
        if (isFog) return new String[] { "foggy-01.jpg", "true" };
        if (isCloud) return new String[] { "cloudy-01.jpg", "true" };
        return new String[] { "sunny-01.jpg", "true" };
    }

    private static String resolveMinutelyNotice(JSONObject minutely, double obsPrecip) {
        if (obsPrecip >= 0.1) {
            return "当前正在降雨 · 记得带伞";
        }
        if (minutely == null) return "";
        JSONArray pts = minutely.optJSONArray("points");
        if (pts == null || pts.length() < 4) return "";
        int run = 0;
        int onsetIdx = -1;
        double peak = 0;
        for (int i = 0; i < pts.length(); i++) {
            JSONObject p = pts.optJSONObject(i);
            double v = p != null ? p.optDouble("precip", 0.0) : 0.0;
            if (v >= 0.05) {
                run++;
                if (v > peak) peak = v;
                if (run >= 3 && onsetIdx < 0) {
                    onsetIdx = i - 2;
                    break;
                }
            } else {
                run = 0;
            }
        }
        if (onsetIdx < 0) return "";
        String word = peak >= 0.7 ? "大雨" : peak >= 0.25 ? "中雨" : "小雨";
        if (onsetIdx <= 1) return "附近 1km 正在下" + word;
        int mins = onsetIdx * 5;
        return mins >= 60 ? "约 1 小时后将有" + word : "约 " + mins + " 分钟后有" + word;
    }
}
