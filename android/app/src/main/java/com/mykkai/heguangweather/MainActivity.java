package com.mykkai.heguangweather;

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

/**
 * 和光天气 · Android 原生主入口
 * 深度适配一加 Ace 5（ColorOS 15 / Android 15 1.5K 120Hz 居中挖孔直屏）及主流国产全面屏：
 * 1. 真 Edge-to-Edge 透明状态栏/手势导航条 + Cutout 短边延伸
 * 2. 物理像素级 WindowInsets -> CSS 变量实时注入（--android-safe-top / --android-safe-bottom）
 * 3. 请求最高 120Hz 刷新率显示模式，保障多城横滑与气象粒子丝滑流畅
 * 4. 锁定 WebView 100% 字体缩放，防止系统“大字模式”撑爆 15 天 / 40 天气象图表
 */
public class MainActivity extends BridgeActivity {

    private int lastTopInsetDp = 36;
    private int lastBottomInsetDp = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChinaLocationPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);

        configureEdgeToEdgeWindow();
        requestPreferredHighRefreshRate();
        configureWebView();
        installInsetsBridge();
    }

    @Override
    public void onResume() {
        super.onResume();
        injectSafeAreaCssVars();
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

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(true);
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
