package com.mykkai.heguangweather.widget;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 桌面小组件统一持久化快照仓（SharedPreferences）：
 * 由 App 前台 WidgetSyncPlugin 与后台 WidgetRefreshWorker 共同维护，
 * 断网或受系统省电限制时优雅展示上一次有效快照，绝不出现空白或 0° 假数据。
 */
public final class WidgetStore {

    private static final String PREFS_NAME = "heguang_widget_store";
    private static final String KEY_SNAPSHOT_JSON = "snapshot_json_v1";
    private static final String KEY_LAST_MANUAL_REFRESH = "last_manual_refresh_ms";

    public static final class HourlyItem {
        public final String label;
        public final int temp;
        public final int code;
        public final String wxKey;
        public final boolean isDay;

        public HourlyItem(String label, int temp, int code, boolean isDay) {
            this(label, temp, code, "", isDay);
        }

        public HourlyItem(String label, int temp, int code, String wxKey, boolean isDay) {
            this.label = label;
            this.temp = temp;
            this.code = code;
            this.wxKey = wxKey != null ? wxKey : "";
            this.isDay = isDay;
        }
    }

    public static final class WeatherSnapshot {
        public String cityId = "";
        public String cityName = "和光天气";
        public String fullName = "点击打开同步实况";
        public double lat = 30.2741;
        public double lon = 120.1551;
        public boolean hasLive = false;
        public int temp = 22;
        public int code = 0;
        public String wxKey = "";
        public String weatherText = "晴";
        public boolean isDay = true;
        public int aqi = 32;
        public String aqiLevel = "优";
        public int tmax = 25;
        public int tmin = 15;
        public String sceneFile = "sunny-01.jpg";
        public boolean isDarkText = true;
        public String rainNotice = "";
        public long updatedAt = 0L;
        public List<HourlyItem> hourly = new ArrayList<>();
    }

    private WidgetStore() {}

    public static void saveSnapshotJson(Context context, String rawJson) {
        if (context == null || rawJson == null || rawJson.trim().isEmpty()) return;
        SharedPreferences sp = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_SNAPSHOT_JSON, rawJson.trim()).apply();
    }

    public static String readSnapshotJson(Context context) {
        if (context == null) return "";
        SharedPreferences sp = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return sp.getString(KEY_SNAPSHOT_JSON, "");
    }

    public static boolean tryAcquireManualRefresh(Context context, long minIntervalMs) {
        SharedPreferences sp = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long last = sp.getLong(KEY_LAST_MANUAL_REFRESH, 0L);
        if (now - last < minIntervalMs) {
            return false;
        }
        sp.edit().putLong(KEY_LAST_MANUAL_REFRESH, now).apply();
        return true;
    }

    public static boolean allowManualRefresh(Context context, long minIntervalMs) {
        return tryAcquireManualRefresh(context, minIntervalMs);
    }

    public static WeatherSnapshot loadSnapshot(Context context) {
        WeatherSnapshot snap = new WeatherSnapshot();
        String raw = readSnapshotJson(context);
        if (raw == null || raw.isEmpty()) {
            return snap;
        }
        try {
            JSONObject obj = new JSONObject(raw);
            snap.hasLive = true;
            snap.cityId = obj.optString("cityId", "");
            snap.cityName = obj.optString("cityName", "和光天气");
            snap.fullName = obj.optString("fullName", snap.cityName);
            snap.lat = obj.optDouble("lat", 30.2741);
            snap.lon = obj.optDouble("lon", 120.1551);
            snap.temp = obj.optInt("temp", 22);
            snap.code = obj.optInt("code", 0);
            snap.wxKey = obj.optString("wxKey", "");
            snap.weatherText = obj.optString("weatherText", "晴");
            snap.isDay = obj.optBoolean("isDay", true);
            snap.aqi = obj.optInt("aqi", 32);
            snap.aqiLevel = obj.optString("aqiLevel", "优");
            snap.tmax = obj.optInt("tmax", snap.temp + 3);
            snap.tmin = obj.optInt("tmin", snap.temp - 4);
            snap.sceneFile = obj.optString("sceneFile", "sunny-01.jpg");
            snap.isDarkText = obj.optBoolean("isDarkText", true);
            snap.rainNotice = obj.optString("rainNotice", "");
            snap.updatedAt = obj.optLong("updatedAt", System.currentTimeMillis());

            JSONArray arr = obj.optJSONArray("hourly");
            if (arr != null) {
                int len = Math.min(4, arr.length());
                for (int i = 0; i < len; i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;
                    snap.hourly.add(
                        new HourlyItem(
                            item.optString("label", "--"),
                            item.optInt("temp", snap.temp),
                            item.optInt("code", snap.code),
                            item.optString("wxKey", ""),
                            item.optBoolean("isDay", snap.isDay)
                        )
                    );
                }
            }
        } catch (Exception ignored) {
            snap.hasLive = false;
        }
        return snap;
    }
}
