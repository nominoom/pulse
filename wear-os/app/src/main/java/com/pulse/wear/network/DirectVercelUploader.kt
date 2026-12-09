package com.pulse.wear.network

import android.content.Context
import android.os.SystemClock
import com.pulse.wear.data.WatchPrefs
import com.pulse.wear.data.WatchSensorMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.TimeUnit

/**
 * Uploads verified on-watch sensor measurements directly from the Pixel Watch
 * to `POST <VERCEL_URL>/api/health/update` over HTTPS (Wi-Fi / Bluetooth-tethered internet).
 * Sends partial `allowedMetrics` so phone-only metrics (Sleep, RHR, HRV, SpO2) are never wiped.
 */
object DirectVercelUploader {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    private const val DEDUPE_HEARTBEAT_MS = 45_000L

    @Volatile
    private var lastSentBody: String? = null

    @Volatile
    private var lastSentElapsedMs: Long = 0L

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .writeTimeout(12, TimeUnit.SECONDS)
            .build()
    }

    suspend fun uploadLatest(
        context: Context,
        explicitToggleKey: String? = null,
        force: Boolean = false
    ): Boolean = withContext(Dispatchers.IO) {
        val appCtx = context.applicationContext
        WatchPrefs.initialize(appCtx)
        WatchPrefs.refreshWatchBattery(appCtx, forceTimestamp = force)

        val baseUrl = WatchPrefs.getApiBaseUrl(appCtx)
        val token = WatchPrefs.getSyncToken(appCtx)
        val snap = WatchPrefs.state.value

        if (baseUrl.isBlank() || baseUrl.contains("your-site.vercel.app")) {
            WatchPrefs.recordSyncOutcome(appCtx, "Set Vercel URL in local.properties", false)
            return@withContext false
        }

        if (token.length < 16) {
            WatchPrefs.recordSyncOutcome(appCtx, "Missing PULSE_SYNC_SECRET", false)
            return@withContext false
        }

        // Only send flags for metrics managed on the watch so phone-only metrics aren't wiped.
        val allowedJson = JSONObject().apply {
            put("heartRate", snap.shareHeartRate)
            if (snap.shareDailySteps || explicitToggleKey == "dailySteps") {
                put("dailySteps", snap.shareDailySteps)
            }
            if (snap.shareDailyCalories || explicitToggleKey == "dailyCalories") {
                put("dailyCalories", snap.shareDailyCalories)
            }
            if (snap.shareWatchBattery || explicitToggleKey == "watchBattery") {
                put("watchBattery", snap.shareWatchBattery)
            }
        }

        val metricsJson = JSONObject()
        if (snap.sharingEnabled) {
            if (snap.shareHeartRate && snap.latestBpm != null && snap.latestBpmTimeMs > 0L) {
                metricsJson.put(
                    "heartRate",
                    JSONObject().apply {
                        put("value", snap.latestBpm)
                        put("measuredAt", Instant.ofEpochMilli(snap.latestBpmTimeMs).toString())
                        put("source", "wear_data_layer")
                    }
                )
            }
            if (snap.shareDailySteps && snap.latestSteps != null && snap.latestStepsTimeMs > 0L) {
                metricsJson.put(
                    "dailySteps",
                    JSONObject().apply {
                        put("value", snap.latestSteps)
                        put("measuredAt", Instant.ofEpochMilli(snap.latestStepsTimeMs).toString())
                    }
                )
            }
            if (snap.shareDailyCalories && snap.latestCaloriesKcal != null && snap.latestCaloriesTimeMs > 0L) {
                metricsJson.put(
                    "dailyCalories",
                    JSONObject().apply {
                        put("value", snap.latestCaloriesKcal)
                        put("measuredAt", Instant.ofEpochMilli(snap.latestCaloriesTimeMs).toString())
                    }
                )
            }
            if (snap.shareWatchBattery && snap.latestBatteryPercent != null && snap.latestBatteryTimeMs > 0L) {
                metricsJson.put(
                    "watchBattery",
                    JSONObject().apply {
                        put("value", snap.latestBatteryPercent)
                        put("measuredAt", Instant.ofEpochMilli(snap.latestBatteryTimeMs).toString())
                    }
                )
            }
        }

        val bodyString = JSONObject().apply {
            put("sharingEnabled", snap.sharingEnabled)
            put(
                "activeMode",
                snap.sharingEnabled && snap.mode == WatchSensorMode.ACTIVE_FIVE_SECOND
            )
            put("allowedMetrics", allowedJson)
            put("metrics", metricsJson)
        }.toString()

        val nowElapsed = SystemClock.elapsedRealtime()
        if (!force &&
            explicitToggleKey == null &&
            bodyString == lastSentBody &&
            nowElapsed - lastSentElapsedMs < DEDUPE_HEARTBEAT_MS
        ) {
            return@withContext true
        }

        val request = runCatching {
            Request.Builder()
                .url("$baseUrl/api/health/update")
                .header("Authorization", "Bearer $token")
                .header("Content-Type", "application/json")
                .post(bodyString.toRequestBody(JSON_MEDIA))
                .build()
        }.getOrElse {
            WatchPrefs.recordSyncOutcome(appCtx, "Invalid Vercel URL", false)
            return@withContext false
        }

        return@withContext runCatching {
            httpClient.newCall(request).execute().use { res ->
                when (res.code) {
                    200 -> {
                        lastSentBody = bodyString
                        lastSentElapsedMs = nowElapsed
                        val label = if (snap.sharingEnabled) "Synced (HTTP 200)" else "Sharing off · Cleared"
                        WatchPrefs.recordSyncOutcome(appCtx, label, true)
                        true
                    }
                    401 -> {
                        WatchPrefs.recordSyncOutcome(appCtx, "Token mismatch (401)", false)
                        false
                    }
                    else -> {
                        WatchPrefs.recordSyncOutcome(appCtx, "HTTP ${res.code}", false)
                        false
                    }
                }
            }
        }.getOrElse {
            WatchPrefs.recordSyncOutcome(appCtx, "Offline / No Wi-Fi", false)
            false
        }
    }
}
