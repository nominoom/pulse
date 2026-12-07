package com.pulse.companion.network

import android.content.Context
import com.pulse.companion.data.CompanionPrefs
import com.pulse.companion.health.HealthConnectManager
import com.pulse.companion.health.HealthReadSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

data class SyncOutcome(
    val success: Boolean,
    val statusMessage: String,
    val snapshot: HealthReadSnapshot?
)

/**
 * Reads verified Health Connect / Wear Data Layer metrics and pushes ONLY enabled,
 * real measurements to `POST /api/health/update`.
 */
class HealthApiUploader(private val context: Context) {

    private val prefs = CompanionPrefs(context)
    private val healthManager = HealthConnectManager(context)

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
        private const val DEDUPE_HEARTBEAT_MS = 60_000L

        @Volatile
        private var lastUploadedPayload: String? = null

        @Volatile
        private var lastUploadedEpochMs: Long = 0L

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(12, TimeUnit.SECONDS)
                .writeTimeout(12, TimeUnit.SECONDS)
                .build()
        }
    }

    suspend fun syncNow(force: Boolean = false): SyncOutcome = withContext(Dispatchers.IO) {
        val baseUrl = prefs.apiBaseUrl
        val token = prefs.syncAuthToken

        if (baseUrl.isBlank() || baseUrl.contains("your-site.vercel.app")) {
            val msg = "Configure your Vercel URL below"
            prefs.serverStatusText = msg
            return@withContext SyncOutcome(false, msg, null)
        }

        if (token.length < 16) {
            val msg = "Configure your sync auth token below"
            prefs.serverStatusText = msg
            return@withContext SyncOutcome(false, msg, null)
        }

        val sharingEnabled = prefs.sharingEnabled
        val activeMode = prefs.activeSyncEnabled
        val metricFlags = prefs.getMetricSharingConfig()
        val snapshot = healthManager.readVerifiedMetrics(prefs.getCachedWearHeartRate())

        val allowedJson = JSONObject().apply {
            put("heartRate", metricFlags.heartRate)
            put("restingHeartRate", metricFlags.restingHeartRate)
            put("dailySteps", metricFlags.dailySteps)
            put("dailyCalories", metricFlags.dailyCalories)
            put("sleepDuration", metricFlags.sleepDuration)
            put("hrv", metricFlags.hrv)
            put("spo2", metricFlags.spo2)
        }

        val metricsJson = JSONObject()
        if (sharingEnabled) {
            fun attachIfEnabled(key: String, enabled: Boolean) {
                if (!enabled) return
                val sample = snapshot.reports[key]?.sample ?: return
                val item = JSONObject().apply {
                    if (sample.isInteger) {
                        put("value", sample.numericValue.roundToInt())
                    } else {
                        put("value", sample.numericValue)
                    }
                    put("measuredAt", sample.measuredAt.toString())
                    if (key == "heartRate" && sample.wireSource != null) {
                        put("source", sample.wireSource)
                    }
                }
                metricsJson.put(key, item)
            }

            attachIfEnabled("heartRate", metricFlags.heartRate)
            attachIfEnabled("restingHeartRate", metricFlags.restingHeartRate)
            attachIfEnabled("dailySteps", metricFlags.dailySteps)
            attachIfEnabled("dailyCalories", metricFlags.dailyCalories)
            attachIfEnabled("sleepDuration", metricFlags.sleepDuration)
            attachIfEnabled("hrv", metricFlags.hrv)
            attachIfEnabled("spo2", metricFlags.spo2)
        }

        val payloadJson = JSONObject().apply {
            put("sharingEnabled", sharingEnabled)
            put("activeMode", sharingEnabled && activeMode)
            put("allowedMetrics", allowedJson)
            put("metrics", metricsJson)
        }

        val payloadString = payloadJson.toString()
        val nowCheckMs = System.currentTimeMillis()
        if (!force &&
            payloadString == lastUploadedPayload &&
            nowCheckMs - lastUploadedEpochMs < DEDUPE_HEARTBEAT_MS
        ) {
            return@withContext SyncOutcome(true, prefs.serverStatusText, snapshot)
        }

        val endpoint = "$baseUrl/api/health/update"
        val request = runCatching {
            Request.Builder()
                .url(endpoint)
                .header("Authorization", "Bearer $token")
                .header("Content-Type", "application/json")
                .post(payloadString.toRequestBody(JSON_MEDIA_TYPE))
                .build()
        }.getOrElse {
            val msg = "Invalid endpoint URL"
            prefs.serverStatusText = msg
            return@withContext SyncOutcome(false, msg, snapshot)
        }

        return@withContext runCatching {
            httpClient.newCall(request).execute().use { response ->
                when (response.code) {
                    200 -> {
                        val nowMs = System.currentTimeMillis()
                        lastUploadedPayload = payloadString
                        lastUploadedEpochMs = nowMs
                        prefs.lastSuccessfulSyncEpochMs = nowMs
                        val msg = if (sharingEnabled) {
                            "Connected (HTTP 200)"
                        } else {
                            "Connected · Public data cleared"
                        }
                        prefs.serverStatusText = msg
                        SyncOutcome(true, msg, snapshot)
                    }
                    401 -> {
                        val msg = "Authentication rejected (HTTP 401)"
                        prefs.serverStatusText = msg
                        SyncOutcome(false, msg, snapshot)
                    }
                    else -> {
                        val msg = "Server error (HTTP ${response.code})"
                        prefs.serverStatusText = msg
                        SyncOutcome(false, msg, snapshot)
                    }
                }
            }
        }.getOrElse { err ->
            val msg = "Network unreachable (${err.javaClass.simpleName})"
            prefs.serverStatusText = msg
            SyncOutcome(false, msg, snapshot)
        }
    }
}
