package com.mykkai.heguangweather;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import androidx.core.os.CancellationSignal;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 零 GMS 依赖的国产安卓原生定位插件：
 * - 专为国内版一加（ColorOS）、小米（HyperOS）、OPPO、vivo、荣耀等无/禁用 Google Play Services 机型设计
 * - 并发调用系统原生 NETWORK_PROVIDER（厂商系统网络定位，室内秒锁）与 GPS_PROVIDER（北斗/GPS 双频卫星）
 * - 智能收敛窗口：拿到 <= 65m 高精度立即返回，否则等待短暂收敛择优返回
 */
@CapacitorPlugin(
    name = "ChinaLocation",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION
            }
        )
    }
)
public class ChinaLocationPlugin extends Plugin {

    private static final float HIGH_ACCURACY_THRESHOLD_METERS = 65f;
    private static final long CONVERGE_WAIT_MS = 2800L;
    private static final long LAST_KNOWN_MAX_AGE_MS = 15 * 60 * 1000L;

    @PluginMethod
    public void getCurrentPosition(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "locationPermsCallback");
            return;
        }
        fetchLocation(call);
    }

    @PermissionCallback
    private void locationPermsCallback(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            fetchLocation(call);
        } else {
            call.reject("未授予位置权限，请在系统设置中开启和光天气的位置权限", "PERMISSION_DENIED");
        }
    }

    @SuppressWarnings("MissingPermission")
    private void fetchLocation(PluginCall call) {
        final Context context = getContext();
        final LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (lm == null || !LocationManagerCompat.isLocationEnabled(lm)) {
            call.reject("系统定位服务未开启", "LOCATION_DISABLED");
            return;
        }

        final int timeoutMs = Math.max(3000, Math.min(15000, call.getInt("timeoutMs", 8500)));
        final List<String> providers = new ArrayList<>();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                    providers.add(LocationManager.FUSED_PROVIDER);
                }
            } catch (Exception ignored) {}
        }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                providers.add(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Exception ignored) {}
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                providers.add(LocationManager.GPS_PROVIDER);
            }
        } catch (Exception ignored) {}

        if (providers.isEmpty()) {
            Location cached = getBestLastKnown(lm);
            if (cached != null) {
                resolveLocation(call, cached);
            } else {
                call.reject("当前无可用定位源，请检查系统定位开关", "NO_PROVIDER");
            }
            return;
        }

        final Handler mainHandler = new Handler(Looper.getMainLooper());
        final AtomicBoolean settled = new AtomicBoolean(false);
        final List<CancellationSignal> signals = new ArrayList<>();
        final Location[] bestHolder = new Location[1];
        final int[] pendingCount = new int[] { providers.size() };
        final Runnable[] convergeRunnable = new Runnable[1];

        final Runnable cleanupAndCancel = () -> {
            for (CancellationSignal sig : signals) {
                try {
                    sig.cancel();
                } catch (Exception ignored) {}
            }
        };

        final Runnable hardTimeout = () -> {
            if (!settled.compareAndSet(false, true)) return;
            cleanupAndCancel.run();
            Location chosen = bestHolder[0] != null ? bestHolder[0] : getBestLastKnown(lm);
            if (chosen != null) {
                resolveLocation(call, chosen);
            } else {
                call.reject("定位超时，请移至窗边或手动选择城市", "TIMEOUT");
            }
        };

        mainHandler.postDelayed(hardTimeout, timeoutMs);

        for (String provider : providers) {
            CancellationSignal signal = new CancellationSignal();
            signals.add(signal);
            try {
                LocationManagerCompat.getCurrentLocation(
                    lm,
                    provider,
                    signal,
                    ContextCompat.getMainExecutor(context),
                    location -> {
                        pendingCount[0] -= 1;
                        if (settled.get()) return;

                        if (location != null) {
                            Location currentBest = bestHolder[0];
                            if (currentBest == null || isBetterLocation(location, currentBest)) {
                                bestHolder[0] = location;
                            }

                            if (bestHolder[0].hasAccuracy() && bestHolder[0].getAccuracy() <= HIGH_ACCURACY_THRESHOLD_METERS) {
                                if (settled.compareAndSet(false, true)) {
                                    mainHandler.removeCallbacks(hardTimeout);
                                    if (convergeRunnable[0] != null) {
                                        mainHandler.removeCallbacks(convergeRunnable[0]);
                                    }
                                    cleanupAndCancel.run();
                                    resolveLocation(call, bestHolder[0]);
                                }
                                return;
                            }

                            if (convergeRunnable[0] == null) {
                                convergeRunnable[0] = () -> {
                                    if (!settled.compareAndSet(false, true)) return;
                                    mainHandler.removeCallbacks(hardTimeout);
                                    cleanupAndCancel.run();
                                    if (bestHolder[0] != null) {
                                        resolveLocation(call, bestHolder[0]);
                                    } else {
                                        call.reject("定位失败", "UNAVAILABLE");
                                    }
                                };
                                mainHandler.postDelayed(convergeRunnable[0], CONVERGE_WAIT_MS);
                            }
                        }

                        if (pendingCount[0] <= 0) {
                            if (settled.compareAndSet(false, true)) {
                                mainHandler.removeCallbacks(hardTimeout);
                                if (convergeRunnable[0] != null) {
                                    mainHandler.removeCallbacks(convergeRunnable[0]);
                                }
                                cleanupAndCancel.run();
                                Location chosen = bestHolder[0] != null ? bestHolder[0] : getBestLastKnown(lm);
                                if (chosen != null) {
                                    resolveLocation(call, chosen);
                                } else {
                                    call.reject("未能获取到位置坐标", "UNAVAILABLE");
                                }
                            }
                        }
                    }
                );
            } catch (Exception ignored) {
                pendingCount[0] -= 1;
            }
        }
    }

    private boolean isBetterLocation(Location candidate, Location currentBest) {
        float candAcc = candidate.hasAccuracy() ? candidate.getAccuracy() : 1000f;
        float bestAcc = currentBest.hasAccuracy() ? currentBest.getAccuracy() : 1000f;
        return candAcc < bestAcc;
    }

    @SuppressWarnings("MissingPermission")
    private Location getBestLastKnown(LocationManager lm) {
        Location best = null;
        long nowNanos = SystemClock.elapsedRealtimeNanos();
        long maxAgeNanos = LAST_KNOWN_MAX_AGE_MS * 1_000_000L;

        for (String provider : lm.getAllProviders()) {
            try {
                Location loc = lm.getLastKnownLocation(provider);
                if (loc == null) continue;
                long ageNanos = nowNanos - loc.getElapsedRealtimeNanos();
                if (ageNanos > maxAgeNanos) continue;
                if (best == null || isBetterLocation(loc, best)) {
                    best = loc;
                }
            } catch (Exception ignored) {}
        }
        return best;
    }

    private void resolveLocation(PluginCall call, Location loc) {
        JSObject ret = new JSObject();
        ret.put("lat", loc.getLatitude());
        ret.put("lon", loc.getLongitude());
        ret.put("accuracy", loc.hasAccuracy() ? loc.getAccuracy() : 150.0);
        ret.put("provider", loc.getProvider() != null ? loc.getProvider() : "native");
        call.resolve(ret);
    }
}
