package com.mykkai.heguangweather.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/**
 * 和光天气 · 2×2 水墨方卡桌面小组件 Provider
 */
public class HeguangWidget2x2Provider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        WidgetStore.WeatherSnapshot snap = WidgetStore.loadSnapshot(context);
        WidgetUpdater.update2x2(context, appWidgetManager, appWidgetIds, snap);
        WidgetRefreshWorker.ensurePeriodicScheduled(context);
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
        WidgetUpdater.update2x2(context, appWidgetManager, new int[] { appWidgetId }, snap);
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
