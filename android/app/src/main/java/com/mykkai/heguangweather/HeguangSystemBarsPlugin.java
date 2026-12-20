package com.mykkai.heguangweather;

import android.app.Activity;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 原生系统栏（状态栏 + 底部手势导航条）深浅色同步插件：
 * 配合前端玄纸宋瓷 / 玄砚秘色双主题实时切换导航条与状态栏前景反色，
 * 补齐 Capacitor StatusBar 插件无法控制底部手势条深浅色的原生空白。
 */
@CapacitorPlugin(name = "HeguangSystemBars")
public class HeguangSystemBarsPlugin extends Plugin {

    @PluginMethod
    public void setBars(PluginCall call) {
        final Boolean lightStatusBar = call.getBoolean("lightStatusBar");
        final Boolean lightNavigationBar = call.getBoolean("lightNavigationBar");
        final Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                Window window = activity.getWindow();
                if (window != null) {
                    WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                    if (controller != null) {
                        if (lightStatusBar != null) {
                            controller.setAppearanceLightStatusBars(lightStatusBar);
                        }
                        if (lightNavigationBar != null) {
                            controller.setAppearanceLightNavigationBars(lightNavigationBar);
                        }
                    }
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }
}
