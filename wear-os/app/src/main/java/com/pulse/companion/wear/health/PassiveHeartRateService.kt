package com.pulse.companion.wear.health

import android.content.Context
import android.os.SystemClock
import androidx.health.services.client.HealthServices
import androidx.health.services.client.PassiveListenerService
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.PassiveListenerConfig
import com.pulse.companion.wear.datalayer.PhoneRelayClient
import com.pulse.companion.wear.datalayer.WatchMonitorMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import java.time.Instant
import kotlin.math.roundToInt

/**
 * Uses `PassiveMonitoringClient` for battery-efficient background heart-rate readings.
 * Note: Wear OS batches passive sensor deliveries on its own schedule; background
 * readings are NOT guaranteed to update every 5 seconds.
 */
class PassiveHeartRateService : PassiveListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewDataPointsReceived(dataPoints: DataPointContainer) {
        val points = dataPoints.getData(DataType.HEART_RATE_BPM)
        if (points.isEmpty()) return

        val bootInstant = Instant.now().minusMillis(SystemClock.elapsedRealtime())
        val newest = points.maxByOrNull { it.getTimeInstant(bootInstant) } ?: return
        val bpm = newest.value.roundToInt()
        if (bpm !in 25..250) return

        val measuredAtMs = newest.getTimeInstant(bootInstant).toEpochMilli()
        scope.launch {
            PhoneRelayClient.sendHeartRateToPhone(
                context = applicationContext,
                bpm = bpm,
                measuredAtEpochMs = measuredAtMs
            )
        }
    }

    companion object {
        suspend fun setEnabled(context: Context, enabled: Boolean) {
            val client = HealthServices.getClient(context.applicationContext).passiveMonitoringClient
            if (enabled) {
                val config = PassiveListenerConfig.builder()
                    .setDataTypes(setOf(DataType.HEART_RATE_BPM))
                    .build()
                client.setPassiveListenerServiceAsync(
                    PassiveHeartRateService::class.java,
                    config
                ).await()
                PhoneRelayClient.updateMode(WatchMonitorMode.PASSIVE_BACKGROUND)
            } else {
                client.clearPassiveListenerServiceAsync().await()
                if (PhoneRelayClient.state.value.mode == WatchMonitorMode.PASSIVE_BACKGROUND) {
                    PhoneRelayClient.updateMode(WatchMonitorMode.OFF)
                }
            }
        }
    }
}
