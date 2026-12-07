package com.pulse.wear.network

import android.content.Context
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
 * Requires zero Health Connect and zero phone companion app.
 */
object DirectVercelUploader {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .writeTimeout(12, TimeUnit.SECONDS)
            .build()
    }

    suspend fun uploadLatest(context: Context): Boolean = withContext(Dispatchers.IO) {
        val appCtx = context.applicationContext
        WatchPrefs.initialize(appCtx)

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

        val allowedJson = JSONObject().apply {
            put("heartRate", snap.shareHeartRate)
            put("restingHeartRate", false)
            put("dailySteps", snap.shareDailySteps)
            put("dailyCalories", snap.shareDailyCalories)
            put("sleepDuration", false)
            put("hrv", false)
            put("spo2", false)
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
        }

        val bodyJson = JSONObject().apply {
            put("sharingEnabled", snap.sharingEnabled)
            put(
                "activeMode",
                snap.sharingEnabled && snap.mode == WatchSensorMode.ACTIVE_FIVE_SECOND
            )
            put("allowedMetrics", allowedJson)
            put("metrics", metricsJson)
        }

        val request = runCatching {
            Request.Builder()
                .url("$baseUrl/api/health/update")
                .header("Authorization", "Bearer $token")
                .header("Content-Type", "application/json")
                .post(bodyJson.toString().toRequestBody(JSON_MEDIA))
                .build()
        }.getOrElse {
            WatchPrefs.recordSyncOutcome(appCtx, "Invalid Vercel URL", false)
            return@withContext false
        }

        return@withContext runCatching {
            httpClient.newCall(request).execute().use { res ->
                when (res.code) {
                    200 -> {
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
