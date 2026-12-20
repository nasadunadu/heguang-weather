package com.mykkai.heguangweather.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import com.mykkai.heguangweather.MainActivity;
import com.mykkai.heguangweather.R;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 统一渲染与派发 4×2 宽卡 & 2×2 方卡 RemoteViews：
 * - 清晰适老字号与高对比色系，自动随昼夜/天象水墨底图切换深浅文字
 * - 点击主体直达对应城市，点击右上刷新热区触发省额即时更新
 */
public final class WidgetUpdater {

    public static final String ACTION_WIDGET_REFRESH = "com.mykkai.heguangweather.ACTION_WIDGET_REFRESH";

    private static final int[] HOUR_LABEL_IDS = {
        R.id.widget_hour_label_0,
        R.id.widget_hour_label_1,
        R.id.widget_hour_label_2,
        R.id.widget_hour_label_3,
    };
    private static final int[] HOUR_ICON_IDS = {
        R.id.widget_hour_icon_0,
        R.id.widget_hour_icon_1,
        R.id.widget_hour_icon_2,
        R.id.widget_hour_icon_3,
    };
    private static final int[] HOUR_TEMP_IDS = {
        R.id.widget_hour_temp_0,
        R.id.widget_hour_temp_1,
        R.id.widget_hour_temp_2,
        R.id.widget_hour_temp_3,
    };

    private WidgetUpdater() {}

    public static boolean hasAnyActiveWidgets(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids42 = mgr.getAppWidgetIds(new ComponentName(context, HeguangWidget4x2Provider.class));
        int[] ids22 = mgr.getAppWidgetIds(new ComponentName(context, HeguangWidget2x2Provider.class));
        return (ids42 != null && ids42.length > 0) || (ids22 != null && ids22.length > 0);
    }

    public static void updateAllWidgets(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        WidgetStore.WeatherSnapshot snap = WidgetStore.loadSnapshot(context);

        int[] ids42 = mgr.getAppWidgetIds(new ComponentName(context, HeguangWidget4x2Provider.class));
        if (ids42 != null && ids42.length > 0) {
            update4x2(context, mgr, ids42, snap);
        }

        int[] ids22 = mgr.getAppWidgetIds(new ComponentName(context, HeguangWidget2x2Provider.class));
        if (ids22 != null && ids22.length > 0) {
            update2x2(context, mgr, ids22, snap);
        }
    }

    public static void update4x2(
        Context context,
        AppWidgetManager mgr,
        int[] appWidgetIds,
        WidgetStore.WeatherSnapshot snap
    ) {
        float density = context.getResources().getDisplayMetrics().density;
        float radiusPx = 24f * density;
        Bitmap bg = WidgetBitmapRenderer.renderBackdrop(
            context,
            snap.sceneFile,
            snap.isDarkText,
            680,
            320,
            radiusPx
        );

        boolean useNightGlaze = WidgetBitmapRenderer.shouldUseNightGlaze(context, snap.isDarkText);
        boolean effectiveDarkText = snap.isDarkText && !useNightGlaze;

        int primaryInk = useNightGlaze
            ? Color.parseColor("#EAE5DA")
            : (effectiveDarkText ? Color.parseColor("#162733") : Color.parseColor("#FFFFFF"));
        int secondaryInk = useNightGlaze
            ? Color.parseColor("#C4D4DF")
            : (effectiveDarkText ? Color.parseColor("#354C5B") : Color.parseColor("#E3EEF7"));
        int mutedInk = useNightGlaze
            ? Color.parseColor("#9CB2C0")
            : (effectiveDarkText ? Color.parseColor("#4B6170") : Color.parseColor("#C2D5E6"));

        String timeStamp = formatTime(snap.updatedAt);

        for (int widgetId : appWidgetIds) {
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_heguang_4x2);
            rv.setImageViewBitmap(R.id.widget_bg_image, bg);

            rv.setTextViewText(R.id.widget_city_name, snap.cityName);
            rv.setTextColor(R.id.widget_city_name, primaryInk);

            rv.setTextViewText(R.id.widget_temp, snap.hasLive ? snap.temp + "°" : "--°");
            rv.setTextColor(R.id.widget_temp, primaryInk);

            String statusLine = snap.hasLive
                ? snap.weatherText + " · 空气" + snap.aqiLevel + " " + snap.aqi
                : "轻点打开同步实时气象";
            rv.setTextViewText(R.id.widget_status_line, statusLine);
            rv.setTextColor(R.id.widget_status_line, secondaryInk);

            rv.setTextViewText(
                R.id.widget_high_low,
                snap.hasLive ? "最高 " + snap.tmax + "°  最低 " + snap.tmin + "°" : "零广告 · 1km 实况"
            );
            rv.setTextColor(R.id.widget_high_low, mutedInk);

            if (snap.rainNotice != null && !snap.rainNotice.trim().isEmpty()) {
                String noticeTrimmed = snap.rainNotice.trim();
                String prefix = resolveNoticeIconPrefix(snap.code, snap.wxKey, noticeTrimmed);
                rv.setViewVisibility(R.id.widget_rain_pill, View.VISIBLE);
                rv.setTextViewText(R.id.widget_rain_pill, prefix + noticeTrimmed);
                rv.setViewVisibility(R.id.widget_high_low, View.GONE);
            } else {
                rv.setViewVisibility(R.id.widget_rain_pill, View.GONE);
                rv.setViewVisibility(R.id.widget_high_low, View.VISIBLE);
            }

            rv.setTextViewText(R.id.widget_updated_time, "↻ " + timeStamp);
            rv.setTextColor(R.id.widget_updated_time, mutedInk);

            int iconSizePx = Math.round(28 * density);
            for (int i = 0; i < 4; i++) {
                if (i < snap.hourly.size()) {
                    WidgetStore.HourlyItem h = snap.hourly.get(i);
                    rv.setTextViewText(HOUR_LABEL_IDS[i], h.label);
                    rv.setTextColor(HOUR_LABEL_IDS[i], mutedInk);
                    rv.setTextViewText(HOUR_TEMP_IDS[i], h.temp + "°");
                    rv.setTextColor(HOUR_TEMP_IDS[i], primaryInk);
                    Bitmap iconBmp = WidgetBitmapRenderer.renderWeatherIcon(
                        h.code,
                        h.wxKey,
                        h.isDay,
                        !effectiveDarkText,
                        iconSizePx
                    );
                    rv.setImageViewBitmap(HOUR_ICON_IDS[i], iconBmp);
                } else {
                    rv.setTextViewText(HOUR_LABEL_IDS[i], "--");
                    rv.setTextColor(HOUR_LABEL_IDS[i], mutedInk);
                    rv.setTextViewText(HOUR_TEMP_IDS[i], "--");
                    rv.setTextColor(HOUR_TEMP_IDS[i], primaryInk);
                }
            }

            rv.setOnClickPendingIntent(R.id.widget_root, buildOpenAppIntent(context, snap.cityId, widgetId));
            rv.setOnClickPendingIntent(
                R.id.widget_updated_time,
                buildRefreshIntent(context, HeguangWidget4x2Provider.class, widgetId)
            );

            mgr.updateAppWidget(widgetId, rv);
        }
    }

    public static void update2x2(
        Context context,
        AppWidgetManager mgr,
        int[] appWidgetIds,
        WidgetStore.WeatherSnapshot snap
    ) {
        float density = context.getResources().getDisplayMetrics().density;
        float radiusPx = 24f * density;
        Bitmap bg = WidgetBitmapRenderer.renderBackdrop(
            context,
            snap.sceneFile,
            snap.isDarkText,
            340,
            340,
            radiusPx
        );
        boolean useNightGlaze = WidgetBitmapRenderer.shouldUseNightGlaze(context, snap.isDarkText);
        boolean effectiveDarkText = snap.isDarkText && !useNightGlaze;

        Bitmap mainIcon = WidgetBitmapRenderer.renderWeatherIcon(
            snap.code,
            snap.wxKey,
            snap.isDay,
            !effectiveDarkText,
            Math.round(38 * density)
        );

        int primaryInk = useNightGlaze
            ? Color.parseColor("#EAE5DA")
            : (effectiveDarkText ? Color.parseColor("#162733") : Color.parseColor("#FFFFFF"));
        int secondaryInk = useNightGlaze
            ? Color.parseColor("#C4D4DF")
            : (effectiveDarkText ? Color.parseColor("#354C5B") : Color.parseColor("#E3EEF7"));

        for (int widgetId : appWidgetIds) {
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_heguang_2x2);
            rv.setImageViewBitmap(R.id.widget_bg_image, bg);
            rv.setImageViewBitmap(R.id.widget_main_icon, mainIcon);

            rv.setTextViewText(R.id.widget_city_name, snap.cityName);
            rv.setTextColor(R.id.widget_city_name, primaryInk);

            rv.setTextViewText(R.id.widget_temp, snap.hasLive ? snap.temp + "°" : "--°");
            rv.setTextColor(R.id.widget_temp, primaryInk);

            String summary = snap.hasLive
                ? snap.weatherText + " · " + snap.tmax + "°/" + snap.tmin + "° · " + snap.aqiLevel
                : "轻点打开同步";
            rv.setTextViewText(R.id.widget_summary_line, summary);
            rv.setTextColor(R.id.widget_summary_line, secondaryInk);

            rv.setOnClickPendingIntent(R.id.widget_root, buildOpenAppIntent(context, snap.cityId, widgetId + 10000));
            mgr.updateAppWidget(widgetId, rv);
        }
    }

    private static PendingIntent buildOpenAppIntent(Context context, String cityId, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (cityId != null && !cityId.isEmpty()) {
            intent.putExtra(MainActivity.EXTRA_WIDGET_CITY_ID, cityId);
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent buildRefreshIntent(Context context, Class<?> providerCls, int requestCode) {
        Intent intent = new Intent(context, providerCls);
        intent.setAction(ACTION_WIDGET_REFRESH);
        return PendingIntent.getBroadcast(
            context,
            requestCode + 20000,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static String resolveNoticeIconPrefix(int code, String wxKey, String notice) {
        if (code >= 95 || "hail".equals(wxKey) || notice.contains("雷") || notice.contains("雹")) {
            return "⚡ ";
        }
        if (
            "sleet".equals(wxKey) ||
            (code >= 71 && code <= 86) ||
            code == 66 ||
            code == 67 ||
            notice.contains("雪") ||
            notice.contains("冻")
        ) {
            return "❄ ";
        }
        return "☂ ";
    }

    private static String formatTime(long tsMs) {
        if (tsMs <= 0L) return "--:--";
        return new SimpleDateFormat("HH:mm", Locale.CHINA).format(new Date(tsMs));
    }
}
