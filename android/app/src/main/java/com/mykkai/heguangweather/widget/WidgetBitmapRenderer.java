package com.mykkai.heguangweather.widget;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import java.io.InputStream;

/**
 * 原生水墨风桌面小组件图形渲染器：
 * 1. 直接经 AssetManager 读取 Capacitor 既有 assets/public/scenes/*.jpg（0 KB 额外 APK 体积增量）
 * 2. 降采样 + 24dp Material You 圆角裁切 + 昼间宣纸柔光 / 星夜深靛渐变，保证文字高对比清晰易读
 * 3. 内置矢量级精致天气图标绘制（晴/多云/阴/雨/雷/雪/雾/夜月），任意 DPI 锐利清晰
 */
public final class WidgetBitmapRenderer {

    private WidgetBitmapRenderer() {}

    public static boolean isSystemNightMode(Context context) {
        if (context == null || context.getResources() == null || context.getResources().getConfiguration() == null) {
            return false;
        }
        int nightMask = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightMask == Configuration.UI_MODE_NIGHT_YES;
    }

    public static boolean shouldUseNightGlaze(Context context, boolean snapIsDarkText) {
        return isSystemNightMode(context) && snapIsDarkText;
    }

    public static Bitmap renderBackdrop(
        Context context,
        String sceneFile,
        boolean isDarkText,
        int widthPx,
        int heightPx,
        float radiusPx
    ) {
        Bitmap out = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);

        boolean useNightGlaze = shouldUseNightGlaze(context, isDarkText);
        boolean effectiveDarkText = isDarkText && !useNightGlaze;

        Bitmap scene = decodeSceneFromAssets(context, sceneFile, widthPx, heightPx);

        // 先构造圆角裁切层
        Path clipPath = new Path();
        RectF bounds = new RectF(0, 0, widthPx, heightPx);
        clipPath.addRoundRect(bounds, radiusPx, radiusPx, Path.Direction.CW);
        canvas.save();
        canvas.clipPath(clipPath);

        // 兜底底色
        canvas.drawColor(
            effectiveDarkText
                ? Color.parseColor("#ECE7DB")
                : (useNightGlaze ? Color.parseColor("#101A22") : Color.parseColor("#182B45"))
        );

        if (scene != null) {
            drawCenterCrop(canvas, scene, widthPx, heightPx);
            scene.recycle();
        }

        // 柔和护字渐变：系统深色下白昼卡自动罩一层暮青暗釉，保留白昼意境而不刺眼
        Paint overlay = new Paint(Paint.ANTI_ALIAS_FLAG);
        if (useNightGlaze) {
            overlay.setColor(Color.argb(170, 16, 26, 34));
        } else if (effectiveDarkText) {
            overlay.setShader(
                new LinearGradient(
                    0,
                    0,
                    widthPx,
                    heightPx,
                    new int[] {
                        Color.argb(176, 248, 244, 235),
                        Color.argb(118, 246, 241, 232),
                        Color.argb(82, 242, 237, 226),
                    },
                    new float[] { 0f, 0.52f, 1f },
                    Shader.TileMode.CLAMP
                )
            );
        } else {
            overlay.setShader(
                new LinearGradient(
                    0,
                    0,
                    widthPx,
                    heightPx,
                    new int[] {
                        Color.argb(150, 12, 26, 44),
                        Color.argb(112, 16, 36, 58),
                        Color.argb(142, 10, 22, 38),
                    },
                    new float[] { 0f, 0.55f, 1f },
                    Shader.TileMode.CLAMP
                )
            );
        }
        canvas.drawRect(bounds, overlay);

        // 极细 1px 内描边，让浅色/深色壁纸上卡片边界都利落精致
        Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
        border.setStyle(Paint.Style.STROKE);
        border.setStrokeWidth(Math.max(1.5f, widthPx / 260f));
        border.setColor(
            effectiveDarkText
                ? Color.argb(90, 255, 255, 255)
                : (useNightGlaze ? Color.argb(66, 174, 210, 224) : Color.argb(58, 255, 255, 255))
        );
        canvas.drawRoundRect(
            new RectF(1, 1, widthPx - 1, heightPx - 1),
            radiusPx,
            radiusPx,
            border
        );

        canvas.restore();
        return out;
    }

    private static Bitmap decodeSceneFromAssets(Context context, String sceneFile, int reqW, int reqH) {
        String safeFile = (sceneFile == null || sceneFile.trim().isEmpty()) ? "sunny-01.jpg" : sceneFile.trim();
        if (safeFile.contains("/") || safeFile.contains("..")) {
            safeFile = "sunny-01.jpg";
        }
        String assetPath = "public/scenes/" + safeFile;
        try {
            BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
            boundsOpts.inJustDecodeBounds = true;
            try (InputStream is = context.getAssets().open(assetPath)) {
                BitmapFactory.decodeStream(is, null, boundsOpts);
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = calculateInSampleSize(boundsOpts.outWidth, boundsOpts.outHeight, reqW, reqH);
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            try (InputStream is2 = context.getAssets().open(assetPath)) {
                return BitmapFactory.decodeStream(is2, null, opts);
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private static int calculateInSampleSize(int width, int height, int reqW, int reqH) {
        int inSampleSize = 1;
        if (height > reqH || width > reqW) {
            int halfH = height / 2;
            int halfW = width / 2;
            while ((halfH / inSampleSize) >= reqH && (halfW / inSampleSize) >= reqW) {
                inSampleSize *= 2;
            }
        }
        return Math.max(1, inSampleSize);
    }

    private static void drawCenterCrop(Canvas canvas, Bitmap src, int dstW, int dstH) {
        float scale = Math.max((float) dstW / src.getWidth(), (float) dstH / src.getHeight());
        int cropW = Math.round(dstW / scale);
        int cropH = Math.round(dstH / scale);
        int left = Math.max(0, (src.getWidth() - cropW) / 2);
        int top = Math.max(0, (src.getHeight() - cropH) / 2);
        Rect srcRect = new Rect(left, top, Math.min(src.getWidth(), left + cropW), Math.min(src.getHeight(), top + cropH));
        Rect dstRect = new Rect(0, 0, dstW, dstH);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        canvas.drawBitmap(src, srcRect, dstRect, p);
    }

    /** 绘制与和光天气一致的清爽天气图标 */
    public static Bitmap renderWeatherIcon(int wmoCode, boolean isDay, boolean onDarkBg, int sizePx) {
        return renderWeatherIcon(wmoCode, "", isDay, onDarkBg, sizePx);
    }

    public static Bitmap renderWeatherIcon(
        int wmoCode,
        String wxKey,
        boolean isDay,
        boolean onDarkBg,
        int sizePx
    ) {
        Bitmap bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float s = sizePx;

        boolean isSleet = "sleet".equals(wxKey);
        boolean isHazeOrDust =
            "haze".equals(wxKey) || "dust".equals(wxKey) || "sandstorm".equals(wxKey);
        boolean isThunder = "hail".equals(wxKey) || wmoCode == 95 || wmoCode == 96 || wmoCode == 99;
        boolean isSnow = !isSleet && ((wmoCode >= 71 && wmoCode <= 77) || wmoCode == 85 || wmoCode == 86);
        boolean isRain =
            !isSleet && ((wmoCode >= 51 && wmoCode <= 67) || (wmoCode >= 80 && wmoCode <= 82) || isThunder);
        boolean isFog = wmoCode == 45 || wmoCode == 48 || isHazeOrDust;
        boolean isCloud = wmoCode == 3;
        boolean isPartly = wmoCode == 2;

        if (!isSleet && !isRain && !isSnow && !isFog && !isCloud && !isPartly) {
            if (isDay) {
                // 暖金晴日
                p.setColor(Color.parseColor("#E9A33A"));
                c.drawCircle(s * 0.5f, s * 0.5f, s * 0.25f, p);
                p.setStrokeWidth(s * 0.065f);
                p.setStrokeCap(Paint.Cap.ROUND);
                for (int i = 0; i < 8; i++) {
                    double rad = Math.toRadians(i * 45);
                    float x1 = s * 0.5f + (float) Math.cos(rad) * s * 0.34f;
                    float y1 = s * 0.5f + (float) Math.sin(rad) * s * 0.34f;
                    float x2 = s * 0.5f + (float) Math.cos(rad) * s * 0.43f;
                    float y2 = s * 0.5f + (float) Math.sin(rad) * s * 0.43f;
                    c.drawLine(x1, y1, x2, y2, p);
                }
            } else {
                // 新月（用离屏透明抠出月牙）
                Bitmap moon = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
                Canvas mc = new Canvas(moon);
                Paint mp = new Paint(Paint.ANTI_ALIAS_FLAG);
                mp.setColor(Color.parseColor("#F7D47A"));
                mc.drawCircle(s * 0.48f, s * 0.52f, s * 0.30f, mp);
                mp.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
                mc.drawCircle(s * 0.63f, s * 0.41f, s * 0.26f, mp);
                c.drawBitmap(moon, 0, 0, null);
                moon.recycle();
            }
            return bmp;
        }

        // 若多云，白天在云后画暖阳，夜间在云后画弯月（杜绝深夜多云画黄太阳圆球 P2-07）
        if (isPartly) {
            if (isDay) {
                p.setColor(Color.parseColor("#E9A33A"));
                c.drawCircle(s * 0.66f, s * 0.35f, s * 0.19f, p);
            } else {
                Bitmap moon = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
                Canvas mc = new Canvas(moon);
                Paint mp = new Paint(Paint.ANTI_ALIAS_FLAG);
                mp.setColor(Color.parseColor("#F5D37B"));
                mc.drawCircle(s * 0.65f, s * 0.35f, s * 0.19f, mp);
                mp.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
                mc.drawCircle(s * 0.75f, s * 0.28f, s * 0.165f, mp);
                c.drawBitmap(moon, 0, 0, null);
                moon.recycle();
            }
        }

        // 云团本体
        int cloudColor;
        if (isRain || isThunder) {
            cloudColor = onDarkBg ? Color.parseColor("#C7DFF0") : Color.parseColor("#547892");
        } else if (isSnow || isSleet) {
            cloudColor = onDarkBg ? Color.parseColor("#DCEBF7") : Color.parseColor("#6D8EA4");
        } else if (isCloud || isFog) {
            cloudColor = onDarkBg ? Color.parseColor("#CFDDE8") : Color.parseColor("#6D8391");
        } else {
            cloudColor = onDarkBg ? Color.parseColor("#F0F6FA") : Color.parseColor("#7E97A6");
        }

        p.setColor(cloudColor);
        float cy = (isSleet || isRain || isSnow || isFog) ? s * 0.45f : s * 0.58f;
        c.drawCircle(s * 0.36f, cy, s * 0.19f, p);
        c.drawCircle(s * 0.56f, cy - s * 0.06f, s * 0.22f, p);
        c.drawCircle(s * 0.72f, cy + s * 0.03f, s * 0.15f, p);
        c.drawRoundRect(
            new RectF(s * 0.22f, cy, s * 0.84f, cy + s * 0.18f),
            s * 0.09f,
            s * 0.09f,
            p
        );

        if (isSleet) {
            p.setColor(onDarkBg ? Color.parseColor("#77CEFF") : Color.parseColor("#2A7EA8"));
            p.setStrokeWidth(s * 0.065f);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawLine(s * 0.35f, s * 0.69f, s * 0.30f, s * 0.85f, p);
            c.drawLine(s * 0.71f, s * 0.69f, s * 0.66f, s * 0.85f, p);
            p.setColor(onDarkBg ? Color.parseColor("#E6F4FF") : Color.parseColor("#4C8CAE"));
            c.drawCircle(s * 0.52f, s * 0.81f, s * 0.055f, p);
        } else if (isRain) {
            p.setColor(onDarkBg ? Color.parseColor("#77CEFF") : Color.parseColor("#2A7EA8"));
            p.setStrokeWidth(s * 0.065f);
            p.setStrokeCap(Paint.Cap.ROUND);
            float[] xs = new float[] { 0.34f, 0.52f, 0.70f };
            for (int i = 0; i < xs.length; i++) {
                float rx = s * xs[i];
                float ry = s * (i == 1 ? 0.72f : 0.69f);
                c.drawLine(rx, ry, rx - s * 0.05f, ry + s * 0.16f, p);
            }
        } else if (isSnow) {
            p.setColor(onDarkBg ? Color.parseColor("#E6F4FF") : Color.parseColor("#4C8CAE"));
            c.drawCircle(s * 0.35f, s * 0.78f, s * 0.055f, p);
            c.drawCircle(s * 0.53f, s * 0.84f, s * 0.055f, p);
            c.drawCircle(s * 0.71f, s * 0.78f, s * 0.055f, p);
        } else if (isFog) {
            p.setColor(onDarkBg ? Color.argb(190, 225, 238, 248) : Color.parseColor("#7D94A1"));
            p.setStrokeWidth(s * 0.06f);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawLine(s * 0.24f, s * 0.74f, s * 0.78f, s * 0.74f, p);
            c.drawLine(s * 0.30f, s * 0.85f, s * 0.72f, s * 0.85f, p);
        }

        return bmp;
    }
}
