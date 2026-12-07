package com.pulse.companion.wear

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import com.pulse.companion.data.CompanionPrefs
import com.pulse.companion.network.HealthApiUploader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Receives real-time heart-rate readings sent by the optional Wear OS app over
 * the Wear OS Data Layer API (`/pulse/heart_rate` formatted as `"<bpm>|<epochMs>"`).
 * Throttles immediate HTTPS uploads to ~5-second intervals to protect free-tier quotas.
 */
class WearDataLayerListenerService : WearableListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onMessageReceived(messageEvent: MessageEvent) {
        if (messageEvent.path != PATH_HEART_RATE) {
            super.onMessageReceived(messageEvent)
            return
        }

        val text = messageEvent.data.decodeToString()
        val parts = text.split("|")
        if (parts.size < 2) return

        val bpm = parts[0].toIntOrNull() ?: return
        val measuredAtMs = parts[1].toLongOrNull() ?: return

        val prefs = CompanionPrefs(applicationContext)
        val accepted = prefs.recordWearHeartRateIfNewer(bpm, measuredAtMs)
        if (!accepted || !prefs.sharingEnabled) return

        // If ActiveSyncService is already running its 5s loop, it will pick up the cached reading.
        if (prefs.activeSyncEnabled) return

        val nowMs = System.currentTimeMillis()
        if (nowMs - prefs.lastWearUploadEpochMs < MIN_UPLOAD_GAP_MS) return
        prefs.lastWearUploadEpochMs = nowMs

        scope.launch {
            HealthApiUploader(applicationContext).syncNow()
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val PATH_HEART_RATE = "/pulse/heart_rate"
        private const val MIN_UPLOAD_GAP_MS = 4_500L
    }
}
