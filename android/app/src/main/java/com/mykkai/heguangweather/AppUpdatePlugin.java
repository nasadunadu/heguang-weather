package com.mykkai.heguangweather;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 轻量原生外部下载拉起插件：
 * 直接通过系统 Intent.ACTION_VIEW 拉起浏览器下载最新签名 APK，
 * 无需申请敏感的 REQUEST_INSTALL_PACKAGES 权限，兼容一加/三星/小米/OPPO/vivo 全系机型。
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    @PluginMethod
    public void openDownloadUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("无效的下载地址");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("无法拉起系统浏览器: " + e.getMessage());
        }
    }
}
