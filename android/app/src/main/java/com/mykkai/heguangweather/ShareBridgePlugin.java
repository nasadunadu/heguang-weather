package com.mykkai.heguangweather;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * 原生分享与免权限保存相册桥接：
 * - shareImage：经由已有 FileProvider 生成安全 content:// URI，拉起系统 ACTION_SEND 面板
 * - saveImageToGallery：Android 10+ 走 MediaStore 零存储权限写入 Pictures/HeguangWeather/；
 *   Android 9 及以下自动回退系统分享面板，全程严守零敏感权限红线。
 */
@CapacitorPlugin(name = "ShareBridge")
public class ShareBridgePlugin extends Plugin {

    private static byte[] decodeDataUrl(String dataUrl) {
        if (dataUrl == null || dataUrl.isEmpty()) return null;
        int commaIdx = dataUrl.indexOf(',');
        String b64 = commaIdx >= 0 ? dataUrl.substring(commaIdx + 1) : dataUrl;
        return Base64.decode(b64, Base64.DEFAULT);
    }

    private static String sanitizeFileName(String raw) {
        String name = (raw == null || raw.trim().isEmpty()) ? "heguang-weather.png" : raw.trim();
        name = name.replaceAll("[^a-zA-Z0-9._\\-\\u4e00-\\u9fa5]", "_");
        if (!name.toLowerCase().endsWith(".png")) {
            name = name + ".png";
        }
        return name;
    }

    private Uri writeToShareCache(byte[] bytes, String fileName) throws Exception {
        File dir = new File(getContext().getCacheDir(), "share");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IllegalStateException("无法创建分享缓存目录");
        }
        File outFile = new File(dir, sanitizeFileName(fileName));
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            fos.flush();
        }
        String authority = getContext().getPackageName() + ".fileprovider";
        return FileProvider.getUriForFile(getContext(), authority, outFile);
    }

    private void launchShareSheet(Uri uri, String text) {
        Intent shareIntent = new Intent(Intent.ACTION_SEND);
        shareIntent.setType("image/png");
        shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
        if (text != null && !text.trim().isEmpty()) {
            shareIntent.putExtra(Intent.EXTRA_TEXT, text.trim());
        }
        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(shareIntent, "分享和光天气卡片");
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(chooser);
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        String fileName = call.getString("fileName", "heguang-weather.png");
        String text = call.getString("text", "");
        try {
            byte[] bytes = decodeDataUrl(dataUrl);
            if (bytes == null || bytes.length == 0) {
                call.reject("分享图片数据为空");
                return;
            }
            Uri uri = writeToShareCache(bytes, fileName);
            launchShareSheet(uri, text);
            call.resolve();
        } catch (Exception e) {
            call.reject("调起系统分享失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void saveImageToGallery(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        String fileName = sanitizeFileName(call.getString("fileName", "heguang-weather.png"));
        try {
            byte[] bytes = decodeDataUrl(dataUrl);
            if (bytes == null || bytes.length == 0) {
                call.reject("保存图片数据为空");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                values.put(
                    MediaStore.Images.Media.RELATIVE_PATH,
                    Environment.DIRECTORY_PICTURES + File.separator + "HeguangWeather"
                );
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (itemUri == null) {
                    throw new IllegalStateException("MediaStore 创建图片记录失败");
                }
                try (OutputStream os = resolver.openOutputStream(itemUri)) {
                    if (os == null) {
                        throw new IllegalStateException("无法打开相册输出流");
                    }
                    os.write(bytes);
                    os.flush();
                }
                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(itemUri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
                return;
            }

            // Android 9 及以下不申请敏感存储权限，直接拉起系统分享面板让用户一键保存
            Uri uri = writeToShareCache(bytes, fileName);
            launchShareSheet(uri, "");
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("fallbackShared", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("保存相册失败: " + e.getMessage());
        }
    }
}
