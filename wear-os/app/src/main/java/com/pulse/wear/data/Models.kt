package com.pulse.wear.data

enum class WearMonitoringMode(val wireValue: String, val displayLabel: String) {
    ACTIVE("active", "Active"),
    HIGH_FREQUENCY("high_frequency", "High-Freq (15m)"),
    PASSIVE("passive", "Passive"),
    PAUSED("paused", "Paused")
}

enum class SyncStatus {
    IDLE,
    SYNCING,
    SYNCED,
    BUFFERING_OFFLINE,
    QUOTA_SUSPENDED,
    REVOKED,
    ERROR
}

data class BufferedMeasurement(
    val id: Long,
    val bpm: Int,
    val accuracy: String,
    val mode: String,
    val recordedAtIso: String
)

data class WatchTelemetryState(
    val isPaired: Boolean = false,
    val deviceName: String = "Google Pixel Watch",
    val apiBaseUrl: String = "",
    val currentBpm: Int? = null,
    val currentAccuracy: String = "unknown",
    val monitoringMode: WearMonitoringMode = WearMonitoringMode.PAUSED,
    val isNetworkAvailable: Boolean = false,
    val syncStatus: SyncStatus = SyncStatus.IDLE,
    val bufferedCount: Int = 0,
    val uploadIntervalMs: Long = 5_000L,
    val lastSyncedEpochMs: Long? = null,
    val statusMessage: String? = null
)
