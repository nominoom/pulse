package com.pulse.wear.health

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.PassiveListenerConfig
import com.pulse.wear.data.WearMonitoringMode
import com.pulse.wear.network.CloudSyncEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch

/**
 * Coordinates transitions between Active, High-Frequency, Passive, and Paused
 * sensor pipelines on Wear OS.
 */
class HealthServicesController(
    private val appContext: Context,
    private val syncEngine: CloudSyncEngine
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val passiveClient by lazy {
        HealthServices.getClient(appContext).passiveMonitoringClient
    }

    fun setMode(mode: WearMonitoringMode) {
        when (mode) {
            WearMonitoringMode.ACTIVE,
            WearMonitoringMode.HIGH_FREQUENCY -> {
                disablePassiveListener()
                val startIntent = Intent(appContext, ActiveHeartRateService::class.java).apply {
                    action = ActiveHeartRateService.ACTION_START
                    putExtra(ActiveHeartRateService.EXTRA_MODE, mode.wireValue)
                }
                ContextCompat.startForegroundService(appContext, startIntent)
            }

            WearMonitoringMode.PASSIVE -> {
                stopActiveService()
                enablePassiveListener()
                syncEngine.updateMonitoringMode(WearMonitoringMode.PASSIVE)
            }

            WearMonitoringMode.PAUSED -> {
                stopActiveService()
                disablePassiveListener()
                syncEngine.updateMonitoringMode(WearMonitoringMode.PAUSED)
                syncEngine.triggerImmediateSync()
            }
        }
    }

    private fun stopActiveService() {
        val stopIntent = Intent(appContext, ActiveHeartRateService::class.java).apply {
            action = ActiveHeartRateService.ACTION_STOP
        }
        runCatching { appContext.startService(stopIntent) }
    }

    private fun enablePassiveListener() {
        scope.launch {
            runCatching {
                val config = PassiveListenerConfig.builder()
                    .setDataTypes(setOf(DataType.HEART_RATE_BPM))
                    .build()
                passiveClient.setPassiveListenerServiceAsync(
                    PassiveHeartRateService::class.java,
                    config
                ).await()
            }
        }
    }

    private fun disablePassiveListener() {
        scope.launch {
            runCatching {
                passiveClient.clearPassiveListenerServiceAsync().await()
            }
        }
    }
}
