package com.mykkai.heguangweather.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/**
 * 和光天气 · 4×2 水墨逐时桌面小组件 Provider
 */
public class HeguangWidget4x2Provider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        WidgetStore.WeatherSnapshot snap = WidgetStore.loadSnapshot(context);
        WidgetUpdater.update4x2(context, appWidgetManager, appWidgetIds, snap);
        WidgetRefreshWorker.ensurePeriodicScheduled(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && WidgetUpdater.ACTION_WIDGET_REFRESH.equals(intent.getAction())) {
            // 2 分钟软节流防连点，先重绘缓存再走后台缓存刷新
            WidgetUpdater.updateAllWidgets(context);
            if (WidgetStore.allowManualRefresh(context, 120_000L)) {
                WidgetRefreshWorker.enqueueImmediateRefresh(context);
            }
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        WidgetStore.WeatherSnapshot snap = WidgetStore.loadSnapshot(context);
        WidgetUpdater.update4x2(context, appWidgetManager, new int[] { appWidgetId }, snap);
    }

    @Override
    public void onEnabled(Context context) {
        WidgetRefreshWorker.ensurePeriodicScheduled(context);
    }

    @Override
    public void onDisabled(Context context) {
        if (!WidgetUpdater.hasAnyActiveWidgets(context)) {
            WidgetRefreshWorker.cancelAllScheduled(context);
        }
    }
}
