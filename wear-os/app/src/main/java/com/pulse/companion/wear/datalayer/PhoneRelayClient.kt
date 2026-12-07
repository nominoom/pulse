package com.pulse.companion.wear.datalayer

import android.content.Context
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.tasks.await

enum class WatchMonitorMode {
    OFF,
    PASSIVE_BACKGROUND,
    ACTIVE_FIVE_SECOND
}

data class WatchUiState(
    val mode: WatchMonitorMode = WatchMonitorMode.OFF,
    val latestBpm: Int? = null,
    val phoneConnected: Boolean = false,
    val lastSentEpochMs: Long = 0L
)

/**
 * Relays heart-rate measurements from the Pixel Watch to the paired Pixel phone
 * over the Wear OS Data Layer API (`/pulse/heart_rate`).
 */
object PhoneRelayClient {

    private const val PATH_HEART_RATE = "/pulse/heart_rate"

    private val _state = MutableStateFlow(WatchUiState())
    val state: StateFlow<WatchUiState> = _state.asStateFlow()

    fun updateMode(mode: WatchMonitorMode) {
        _state.value = _state.value.copy(mode = mode)
    }

    suspend fun refreshPhoneConnection(context: Context): Boolean {
        val connected = runCatching {
            Wearable.getNodeClient(context.applicationContext).connectedNodes.await().isNotEmpty()
        }.getOrDefault(false)
        _state.value = _state.value.copy(phoneConnected = connected)
        return connected
    }

    suspend fun sendHeartRateToPhone(
        context: Context,
        bpm: Int,
        measuredAtEpochMs: Long
    ) {
        if (bpm !in 25..250) return
        _state.value = _state.value.copy(latestBpm = bpm)

        val appCtx = context.applicationContext
        runCatching {
            val nodes = Wearable.getNodeClient(appCtx).connectedNodes.await()
            if (nodes.isEmpty()) {
                _state.value = _state.value.copy(phoneConnected = false)
                return
            }

            val payload = "$bpm|$measuredAtEpochMs".encodeToByteArray()
            val msgClient = Wearable.getMessageClient(appCtx)
            for (node in nodes) {
                msgClient.sendMessage(node.id, PATH_HEART_RATE, payload).await()
            }

            _state.value = _state.value.copy(
                phoneConnected = true,
                lastSentEpochMs = System.currentTimeMillis()
            )
        }
    }
}
