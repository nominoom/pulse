package com.pulse.wear.network

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import com.pulse.wear.BuildConfig
import com.pulse.wear.data.CredentialStore
import com.pulse.wear.data.LocalMeasurementBuffer
import com.pulse.wear.data.SyncStatus
import com.pulse.wear.data.WatchTelemetryState
import com.pulse.wear.data.WearMonitoringMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Manages HTTPS pairing, connectivity tracking, adaptive free-tier batch uploads,
 * offline buffering, and automatic backoff against the Vercel Hobby API.
 *
 * Privacy guarantee: Never logs heart rate readings or device authentication tokens.
 */
class CloudSyncEngine(
    private val appContext: Context,
    val credentialStore: CredentialStore,
    val buffer: LocalMeasurementBuffer
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val flushMutex = Mutex()
    private var periodicJob: Job? = null
    private var consecutiveFailures = 0
    private var activeSessionKey: String = UUID.randomUUID().toString()

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _state = MutableStateFlow(
        WatchTelemetryState(
            isPaired = credentialStore.isPaired,
            deviceName = credentialStore.deviceName,
            apiBaseUrl = credentialStore.apiBaseUrl,
            bufferedCount = buffer.count(),
            uploadIntervalMs = credentialStore.uploadIntervalMs,
            isNetworkAvailable = checkValidatedInternet()
        )
    )
    val state: StateFlow<WatchTelemetryState> = _state.asStateFlow()

    init {
        registerConnectivityObserver()
        if (credentialStore.isPaired) {
            startPeriodicSyncLoop()
        }
    }

    fun rotateSessionKey() {
        activeSessionKey = UUID.randomUUID().toString()
    }

    fun onNewSensorMeasurement(
        bpm: Int,
        accuracy: String,
        mode: WearMonitoringMode
    ) {
        val totalBuffered = buffer.enqueue(bpm, accuracy, mode)
        _state.update {
            it.copy(
                currentBpm = bpm,
                currentAccuracy = accuracy,
                monitoringMode = mode,
                bufferedCount = totalBuffered
            )
        }
    }

    fun updateMonitoringMode(mode: WearMonitoringMode) {
        if (mode != _state.value.monitoringMode) {
            rotateSessionKey()
        }
        _state.update { it.copy(monitoringMode = mode) }
    }

    fun setCustomUploadInterval(intervalMs: Long) {
        credentialStore.uploadIntervalMs = intervalMs
        _state.update { it.copy(uploadIntervalMs = credentialStore.uploadIntervalMs) }
    }

    suspend fun claimPairingCode(
        rawApiUrl: String,
        pairingCode: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        val cleanUrl = rawApiUrl.trim().trimEnd('/')
        if (!cleanUrl.startsWith("https://")) {
            return@withContext Result.failure(
                IllegalArgumentException("Vercel URL must start with https://")
            )
        }

        val cleanCode = pairingCode.replace("-", "").replace(" ", "").uppercase()
        if (cleanCode.length < 6) {
            return@withContext Result.failure(
                IllegalArgumentException("Enter the 6-character pairing code")
            )
        }

        val payload = JSONObject().apply {
            put("code", cleanCode)
            put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("appVersion", BuildConfig.VERSION_NAME)
        }

        val request = Request.Builder()
            .url("$cleanUrl/api/devices/pair/claim")
            .post(payload.toString().toRequestBody(JSON_MEDIA_TYPE))
            .header("Accept", "application/json")
            .build()

        return@withContext try {
            httpClient.newCall(request).execute().use { response ->
                val bodyText = response.body?.string().orEmpty()
                val json = runCatching { JSONObject(bodyText) }.getOrNull()

                if (!response.isSuccessful || json == null) {
                    val errMsg = json?.optString("error")
                        ?.takeIf { it.isNotBlank() }
                        ?: "Pairing rejected (${response.code})"
                    return@use Result.failure(IllegalStateException(errMsg))
                }

                val deviceId = json.getString("deviceId")
                val deviceName = json.optString("deviceName", "Google Pixel Watch")
                val token = json.getString("deviceToken")
                val syncCfg = json.optJSONObject("syncConfig")
                val intervalMs = syncCfg?.optLong("uploadIntervalMs", 5_000L) ?: 5_000L
                val highFreqMs = syncCfg?.optLong("highFreqIntervalMs", 1_500L) ?: 1_500L

                credentialStore.savePairedDevice(
                    baseUrl = cleanUrl,
                    id = deviceId,
                    name = deviceName,
                    token = token,
                    initialIntervalMs = intervalMs,
                    initialHighFreqMs = highFreqMs
                )

                _state.update {
                    it.copy(
                        isPaired = true,
                        deviceName = deviceName,
                        apiBaseUrl = cleanUrl,
                        uploadIntervalMs = intervalMs,
                        syncStatus = SyncStatus.IDLE,
                        statusMessage = "Paired securely"
                    )
                }

                startPeriodicSyncLoop()
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Network error contacting Vercel API"))
        }
    }

    fun unpairDevice() {
        periodicJob?.cancel()
        credentialStore.clearPairing()
        _state.update {
            it.copy(
                isPaired = false,
                syncStatus = SyncStatus.IDLE,
                statusMessage = "Watch unpaired"
            )
        }
    }

    fun triggerImmediateSync() {
        scope.launch {
            flushBufferedBatches()
        }
    }

    private fun startPeriodicSyncLoop() {
        periodicJob?.cancel()
        periodicJob = scope.launch {
            while (isActive && credentialStore.isPaired) {
                val baseWait = if (_state.value.monitoringMode == WearMonitoringMode.HIGH_FREQUENCY) {
                    credentialStore.highFreqIntervalMs
                } else {
                    credentialStore.uploadIntervalMs
                }

                // Apply exponential backoff on transient failures (capped at 60s)
                val backoffMultiplier = if (consecutiveFailures == 0) {
                    1L
                } else {
                    (1L shl consecutiveFailures.coerceAtMost(4))
                }
                val effectiveDelay = (baseWait * backoffMultiplier).coerceAtMost(60_000L)

                delay(effectiveDelay)
                flushBufferedBatches()
            }
        }
    }

    suspend fun flushBufferedBatches() {
        if (!credentialStore.isPaired) return

        flushMutex.withLock {
            val pendingTotal = buffer.count()
            if (pendingTotal == 0) {
                return
            }

            val nowMs = System.currentTimeMillis()
            if (credentialStore.suspendUntilEpochMs > nowMs) {
                _state.update {
                    it.copy(
                        syncStatus = SyncStatus.QUOTA_SUSPENDED,
                        bufferedCount = pendingTotal,
                        statusMessage = "Free-tier daily limit reached; buffering locally"
                    )
                }
                return
            }

            if (!checkValidatedInternet()) {
                _state.update {
                    it.copy(
                        isNetworkAvailable = false,
                        syncStatus = SyncStatus.BUFFERING_OFFLINE,
                        bufferedCount = pendingTotal
                    )
                }
                return
            }

            val token = credentialStore.deviceToken ?: return
            val baseUrl = credentialStore.apiBaseUrl

            _state.update { it.copy(syncStatus = SyncStatus.SYNCING, isNetworkAvailable = true) }

            // Drain up to 3 batches per cycle after offline recovery without monopolizing radio
            var batchesSent = 0
            while (batchesSent < 3) {
                val batch = buffer.peekBatch()
                if (batch.isEmpty()) break

                val remainingEstimate = (buffer.count() - batch.size).coerceAtLeast(0)
                val measurementsJson = JSONArray()
                for (item in batch) {
                    measurementsJson.put(
                        JSONObject().apply {
                            put("bpm", item.bpm)
                            put("recordedAt", item.recordedAtIso)
                            put("accuracy", item.accuracy)
                        }
                    )
                }

                val activeMode = _state.value.monitoringMode
                    .takeIf { it != WearMonitoringMode.PAUSED }
                    ?.wireValue
                    ?: batch.last().mode

                val bodyJson = JSONObject().apply {
                    put("measurements", measurementsJson)
                    put("monitoringMode", activeMode)
                    readBatteryPercentage()?.let { put("batteryLevel", it) }
                    put("pendingBufferCount", remainingEstimate)
                    put("clientSessionKey", activeSessionKey)
                    put("appVersion", BuildConfig.VERSION_NAME)
                }

                val request = Request.Builder()
                    .url("$baseUrl/api/ingest")
                    .post(bodyJson.toString().toRequestBody(JSON_MEDIA_TYPE))
                    .header("Authorization", "Bearer $token")
                    .header("Accept", "application/json")
                    .build()

                val outcome = runCatching {
                    httpClient.newCall(request).execute().use { resp ->
                        Pair(resp.code, resp.body?.string().orEmpty())
                    }
                }

                if (outcome.isFailure) {
                    consecutiveFailures++
                    _state.update {
                        it.copy(
                            syncStatus = SyncStatus.BUFFERING_OFFLINE,
                            bufferedCount = buffer.count()
                        )
                    }
                    break
                }

                val (statusCode, respText) = outcome.getOrThrow()
                val respJson = runCatching { JSONObject(respText) }.getOrNull()

                when (statusCode) {
                    in 200..299 -> {
                        consecutiveFailures = 0
                        val remaining = buffer.deleteByIds(batch.map { it.id })
                        applyServerSyncConfig(respJson?.optJSONObject("syncConfig"))
                        _state.update {
                            it.copy(
                                syncStatus = SyncStatus.SYNCED,
                                bufferedCount = remaining,
                                lastSyncedEpochMs = System.currentTimeMillis(),
                                statusMessage = null
                            )
                        }
                        batchesSent++
                        if (remaining == 0) break
                    }

                    401 -> {
                        // Device token revoked from web dashboard
                        unpairDevice()
                        _state.update {
                            it.copy(
                                syncStatus = SyncStatus.REVOKED,
                                statusMessage = "Device revoked in dashboard"
                            )
                        }
                        break
                    }

                    429 -> {
                        // Free-tier quota reached; suspend uploads & buffer locally
                        applyServerSyncConfig(respJson?.optJSONObject("syncConfig"))
                        if (credentialStore.suspendUntilEpochMs <= System.currentTimeMillis()) {
                            credentialStore.suspendUntilEpochMs =
                                System.currentTimeMillis() + 15 * 60_000L
                        }
                        _state.update {
                            it.copy(
                                syncStatus = SyncStatus.QUOTA_SUSPENDED,
                                bufferedCount = buffer.count(),
                                statusMessage = "Paused to stay within $0 free tier"
                            )
                        }
                        break
                    }

                    else -> {
                        consecutiveFailures++
                        _state.update {
                            it.copy(
                                syncStatus = SyncStatus.ERROR,
                                bufferedCount = buffer.count()
                            )
                        }
                        break
                    }
                }
            }
        }
    }

    private fun applyServerSyncConfig(syncCfg: JSONObject?) {
        if (syncCfg == null) return

        val nextInterval = syncCfg.optLong("uploadIntervalMs", -1L)
        if (nextInterval >= 1_000L) {
            credentialStore.uploadIntervalMs = nextInterval
            _state.update { it.copy(uploadIntervalMs = nextInterval) }
        }

        val suspendIso = syncCfg.optString("suspendUntil", "")
        if (suspendIso.isNotBlank() && suspendIso != "null") {
            val epoch = runCatching { Instant.parse(suspendIso).toEpochMilli() }.getOrDefault(0L)
            credentialStore.suspendUntilEpochMs = epoch
        }
    }

    private fun registerConnectivityObserver() {
        runCatching {
            connectivityManager.registerDefaultNetworkCallback(
                object : ConnectivityManager.NetworkCallback() {
                    override fun onCapabilitiesChanged(
                        network: Network,
                        networkCapabilities: NetworkCapabilities
                    ) {
                        val valid = networkCapabilities.hasCapability(
                            NetworkCapabilities.NET_CAPABILITY_INTERNET
                        ) && networkCapabilities.hasCapability(
                            NetworkCapabilities.NET_CAPABILITY_VALIDATED
                        )
                        val wasOffline = !_state.value.isNetworkAvailable
                        _state.update { it.copy(isNetworkAvailable = valid) }
                        if (valid && wasOffline && buffer.count() > 0) {
                            triggerImmediateSync()
                        }
                    }

                    override fun onLost(network: Network) {
                        _state.update { it.copy(isNetworkAvailable = checkValidatedInternet()) }
                    }
                }
            )
        }
    }

    private fun checkValidatedInternet(): Boolean {
        val activeNetwork = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun readBatteryPercentage(): Int? {
        val intent = appContext.registerReceiver(
            null,
            IntentFilter(Intent.ACTION_BATTERY_CHANGED)
        ) ?: return null
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return null
        return ((level * 100f) / scale).toInt().coerceIn(0, 100)
    }

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    }
}
