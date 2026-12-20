package com.mykkai.heguangweather;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.mykkai.heguangweather.widget.WidgetUpdater;
import org.json.JSONObject;

/**
 * 和光天气 · Android 原生主入口
 * 深度适配一加 Ace 5（ColorOS 15 / Android 15 1.5K 120Hz 居中挖孔直屏）及主流国产全面屏：
 * 1. 真 Edge-to-Edge 透明状态栏/手势导航条 + Cutout 短边延伸
 * 2. 物理像素级 WindowInsets -> CSS 变量实时注入（--android-safe-top / --android-safe-bottom）
 * 3. 请求最高 120Hz 刷新率显示模式，保障多城横滑与气象粒子丝滑流畅
 * 4. 锁定 WebView 100% 字体缩放，防止系统“大字模式”撑爆 15 天 / 40 天气象图表
 */
public class MainActivity extends BridgeActivity {

    public static final String EXTRA_WIDGET_CITY_ID = "widget_city_id";

    private int lastTopInsetDp = 36;
    private int lastBottomInsetDp = 0;
    private int lastUiModeNight = Configuration.UI_MODE_NIGHT_UNDEFINED;
    private String pendingWidgetCityId = null;
    private Object screenCaptureCallback = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChinaLocationPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(ShareBridgePlugin.class);
        registerPlugin(WidgetSyncPlugin.class);
        registerPlugin(HeguangSystemBarsPlugin.class);
        super.onCreate(savedInstanceState);

        configureEdgeToEdgeWindow();
        requestPreferredHighRefreshRate();
        configureWebView();
        installInsetsBridge();
        captureWidgetIntent(getIntent());
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (newConfig == null) return;
        int nightMask = newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        if (nightMask != lastUiModeNight) {
            lastUiModeNight = nightMask;
            boolean isNightMode = nightMask == Configuration.UI_MODE_NIGHT_YES;
            Window window = getWindow();
            if (window != null) {
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, window.getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightNavigationBars(!isNightMode);
                }
            }
            try {
                WidgetUpdater.updateAllWidgets(this);
            } catch (Exception ignored) {}
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureWidgetIntent(intent);
        dispatchPendingWidgetCity();
    }

    @Override
    public void onStart() {
        super.onStart();
        registerScreenshotObserver();
    }

    @Override
    public void onStop() {
        unregisterScreenshotObserver();
        super.onStop();
    }

    @Override
    public void onResume() {
        super.onResume();
        injectSafeAreaCssVars();
        dispatchPendingWidgetCity();
    }

    private void registerScreenshotObserver() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return;
        try {
            if (screenCaptureCallback == null) {
                Activity.ScreenCaptureCallback cb = () -> dispatchJsEvent("heguang:screenshot", null);
                screenCaptureCallback = cb;
            }
            registerScreenCaptureCallback(
                getMainExecutor(),
                (Activity.ScreenCaptureCallback) screenCaptureCallback
            );
        } catch (Exception ignored) {}
    }

    private void unregisterScreenshotObserver() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || screenCaptureCallback == null) return;
        try {
            unregisterScreenCaptureCallback((Activity.ScreenCaptureCallback) screenCaptureCallback);
        } catch (Exception ignored) {}
    }

    private void captureWidgetIntent(Intent intent) {
        if (intent == null) return;
        String cityId = intent.getStringExtra(EXTRA_WIDGET_CITY_ID);
        if (cityId != null && !cityId.trim().isEmpty()) {
            pendingWidgetCityId = cityId.trim();
        }
    }

    private void dispatchPendingWidgetCity() {
        if (pendingWidgetCityId == null) return;
        final String targetId = pendingWidgetCityId;
        pendingWidgetCityId = null;
        final String detailJson = JSONObject.quote(targetId);
        // 延迟补发，兼容冷启动时 React 尚未完成首帧挂载
        View root = getWindow().getDecorView();
        root.postDelayed(() -> dispatchJsEvent("heguang:select-city", "{\"cityId\":" + detailJson + "}"), 450);
    }

    private void dispatchJsEvent(String eventName, String detailJson) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js =
            detailJson == null
                ? "window.dispatchEvent(new CustomEvent('" + eventName + "'));"
                : "window.dispatchEvent(new CustomEvent('" + eventName + "',{detail:" + detailJson + "}));";
        webView.post(() -> {
            try {
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {}
        });
    }

    private void configureEdgeToEdgeWindow() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        lastUiModeNight = nightMask;
        boolean isNightMode = nightMask == Configuration.UI_MODE_NIGHT_YES;

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(!isNightMode);
        }
    }

    private void requestPreferredHighRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            Display display = getDisplay();
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode best = current;
            for (Display.Mode mode : display.getSupportedModes()) {
                if (
                    mode.getPhysicalWidth() == current.getPhysicalWidth() &&
                    mode.getPhysicalHeight() == current.getPhysicalHeight() &&
                    mode.getRefreshRate() > best.getRefreshRate()
                ) {
                    best = mode;
                }
            }
            if (best.getModeId() != current.getModeId()) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.preferredDisplayModeId = best.getModeId();
                getWindow().setAttributes(lp);
            }
        } catch (Exception ignored) {}
    }

    private void configureWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setTextZoom(100);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            disableLegacyForceDark(settings);
        }
    }

    @SuppressWarnings("deprecation")
    private void disableLegacyForceDark(WebSettings settings) {
        settings.setForceDark(WebSettings.FORCE_DARK_OFF);
    }

    private void installInsetsBridge() {
        View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
            Insets topInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets navInsets = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());

            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 3.0f;

            lastTopInsetDp = Math.max(24, Math.round(topInsets.top / density));
            lastBottomInsetDp = Math.max(0, Math.round(navInsets.bottom / density));
            injectSafeAreaCssVars();

            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);

        // 首屏加载完成后补发一次，确保 React 挂载后立即拿到精准安全区
        root.postDelayed(this::injectSafeAreaCssVars, 350);
        root.postDelayed(this::injectSafeAreaCssVars, 1200);
    }

    private void injectSafeAreaCssVars() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String js =
            "(function(){var r=document.documentElement;if(!r)return;" +
            "r.setAttribute('data-platform','android-native');" +
            "r.setAttribute('data-standalone','true');" +
            "var t='" + lastTopInsetDp + "px',b='" + lastBottomInsetDp + "px';" +
            "if(r.style.getPropertyValue('--android-safe-top')!==t)r.style.setProperty('--android-safe-top',t);" +
            "if(r.style.getPropertyValue('--android-safe-bottom')!==b)r.style.setProperty('--android-safe-bottom',b);" +
            "try{localStorage.setItem('hgtc_android_insets_v1',JSON.stringify({top:" + lastTopInsetDp + ",bottom:" + lastBottomInsetDp + "}));}catch(e){}" +
            "})();";
        webView.post(() -> {
            try {
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {}
        });
    }
}
