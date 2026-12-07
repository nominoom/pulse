package com.pulse.wear.health

import android.content.Context
import android.os.SystemClock
import androidx.health.services.client.HealthServices
import androidx.health.services.client.PassiveListenerService
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.PassiveListenerConfig
import com.pulse.wear.data.WatchPrefs
import com.pulse.wear.data.WatchSensorMode
import com.pulse.wear.network.DirectVercelUploader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import java.time.Instant
import kotlin.math.roundToInt

/**
 * Battery-efficient background listener using `PassiveMonitoringClient` directly on the watch
 * for Heart Rate, Daily Steps, and Daily Calories. Uploads directly to Vercel over HTTPS.
 * Note: Wear OS batches passive background sensor deliveries on its own schedule and does NOT
 * guarantee 5-second updates in background mode.
 */
class PassiveHeartRateService : PassiveListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewDataPointsReceived(dataPoints: DataPointContainer) {
        WatchPrefs.initialize(applicationContext)
        val nowElapsed = SystemClock.elapsedRealtime()
        val bootInstant = Instant.now().minusMillis(nowElapsed)
        var anyUpdated = false

        // 1. Heart Rate
        val hrPoints = dataPoints.getData(DataType.HEART_RATE_BPM)
        val newestHr = hrPoints.maxByOrNull { it.getTimeInstant(bootInstant) }
        if (newestHr != null) {
            val bpm = newestHr.value.roundToInt()
            val ts = newestHr.getTimeInstant(bootInstant).toEpochMilli()
            if (WatchPrefs.recordHeartRate(applicationContext, bpm, ts)) {
                anyUpdated = true
            }
        }

        // 2. Daily Steps (directly from watch pedometer)
        val stepPoints = dataPoints.getData(DataType.STEPS_DAILY)
        val newestSteps = stepPoints.lastOrNull()
        if (newestSteps != null) {
            val endTs = newestSteps.getEndInstant(bootInstant).toEpochMilli()
            if (WatchPrefs.recordDailySteps(applicationContext, newestSteps.value.toInt(), endTs)) {
                anyUpdated = true
            }
        }

        // 3. Daily Calories (directly from watch activity tracker)
        val calPoints = dataPoints.getData(DataType.CALORIES_DAILY)
        val newestCals = calPoints.lastOrNull()
        if (newestCals != null) {
            val endTs = newestCals.getEndInstant(bootInstant).toEpochMilli()
            if (WatchPrefs.recordDailyCalories(applicationContext, newestCals.value.roundToInt(), endTs)) {
                anyUpdated = true
            }
        }

        if (!anyUpdated || !WatchPrefs.state.value.sharingEnabled) return

        val lastSyncMs = WatchPrefs.state.value.lastSyncedEpochMs
        if (System.currentTimeMillis() - lastSyncMs < MIN_PASSIVE_UPLOAD_GAP_MS) return

        scope.launch {
            DirectVercelUploader.uploadLatest(applicationContext)
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val MIN_PASSIVE_UPLOAD_GAP_MS = 60_000L

        suspend fun setEnabled(context: Context, enabled: Boolean) {
            val appCtx = context.applicationContext
            val client = HealthServices.getClient(appCtx).passiveMonitoringClient
            if (!enabled) {
                runCatching { client.clearPassiveListenerServiceAsync().await() }
                if (WatchPrefs.state.value.mode == WatchSensorMode.PASSIVE_BACKGROUND) {
                    WatchPrefs.setMode(WatchSensorMode.OFF)
                }
                return
            }

            val desired = setOf(
                DataType.HEART_RATE_BPM,
                DataType.STEPS_DAILY,
                DataType.CALORIES_DAILY
            )
            val supported = runCatching {
                client.getCapabilitiesAsync().await().supportedDataTypesPassiveMonitoring
                    .intersect(desired)
            }.getOrDefault(setOf(DataType.HEART_RATE_BPM))

            val toRegister = supported.ifEmpty { setOf(DataType.HEART_RATE_BPM) }
            val config = PassiveListenerConfig.builder()
                .setDataTypes(toRegister)
                .build()

            val registered = runCatching {
                client.setPassiveListenerServiceAsync(
                    PassiveHeartRateService::class.java,
                    config
                ).await()
            }.isSuccess

            if (registered) {
                WatchPrefs.setMode(WatchSensorMode.PASSIVE_BACKGROUND)
            } else {
                WatchPrefs.setMode(WatchSensorMode.OFF)
                WatchPrefs.recordSyncOutcome(appCtx, "Health Services unavailable", false)
            }
        }
    }
}
