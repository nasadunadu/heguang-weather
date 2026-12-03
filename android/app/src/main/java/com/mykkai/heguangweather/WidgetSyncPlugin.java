package com.mykkai.heguangweather;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.mykkai.heguangweather.widget.WidgetRefreshWorker;
import com.mykkai.heguangweather.widget.WidgetStore;
import com.mykkai.heguangweather.widget.WidgetUpdater;

/**
 * 前端实时天气 -> Android 原生桌面 4×2 / 2×2 水墨小组件同步桥：
 * App 每次切城或刷新完实况，毫秒写入 SharedPreferences 并广播重绘桌面小组件（零额外网络消耗）。
 */
@CapacitorPlugin(name = "WidgetSync")
public class WidgetSyncPlugin extends Plugin {

    @PluginMethod
    public void syncWeatherSnapshot(PluginCall call) {
        String payload = call.getString("payload", "");
        if (payload == null || payload.trim().isEmpty()) {
            call.resolve();
            return;
        }
        try {
            WidgetStore.saveSnapshotJson(getContext(), payload);
            WidgetUpdater.updateAllWidgets(getContext());
            if (WidgetUpdater.hasAnyActiveWidgets(getContext())) {
                WidgetRefreshWorker.ensurePeriodicScheduled(getContext());
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("同步桌面小组件失败: " + e.getMessage());
        }
    }
}
