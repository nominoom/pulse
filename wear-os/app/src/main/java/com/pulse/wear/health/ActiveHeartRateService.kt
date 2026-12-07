package com.pulse.wear.health

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.health.services.client.HealthServices
import androidx.health.services.client.MeasureCallback
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import com.pulse.wear.MainActivity
import com.pulse.wear.data.WatchPrefs
import com.pulse.wear.data.WatchSensorMode
import com.pulse.wear.network.DirectVercelUploader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant
import kotlin.math.roundToInt

/**
 * Reads the Pixel Watch optical heart-rate sensor directly via Health Services `MeasureClient`
 * with automatic screen-off `SensorManager` fallback + bounded partial `WakeLock`, uploading
 * directly to Vercel over HTTPS targeting ~5-second live website updates.
 */
class ActiveHeartRateService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val measureClient by lazy {
        HealthServices.getClient(applicationContext).measureClient
    }
    private val sensorManager by lazy {
        getSystemService(Context.SENSOR_SERVICE) as SensorManager
    }
    private val powerManager by lazy {
        getSystemService(Context.POWER_SERVICE) as PowerManager
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var watchdogJob: Job? = null

    @Volatile
    private var measureRegistered = false

    @Volatile
    private var fallbackSensorRegistered = false

    @Volatile
    private var lastSampleElapsedMs = 0L

    @Volatile
    private var lastUploadElapsedMs = 0L

    private val measureCallback = object : MeasureCallback {
        override fun onAvailabilityChanged(
            dataType: DeltaDataType<*, *>,
            availability: Availability
        ) = Unit

        override fun onDataReceived(data: DataPointContainer) {
            val points = data.getData(DataType.HEART_RATE_BPM)
            val latest = points.lastOrNull() ?: return
            val bpm = latest.value.roundToInt()
            if (bpm !in 25..250) return

            val nowElapsed = SystemClock.elapsedRealtime()
            val bootInstant = Instant.now().minusMillis(nowElapsed)
            val measuredAtMs = latest.getTimeInstant(bootInstant).toEpochMilli()

            handleFreshBpm(bpm, measuredAtMs, nowElapsed)
        }
    }

    private val fallbackSensorListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            val raw = event.values.firstOrNull() ?: return
            val bpm = raw.roundToInt()
            if (bpm !in 25..250) return
            handleFreshBpm(bpm, System.currentTimeMillis(), SystemClock.elapsedRealtime())
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    private fun handleFreshBpm(bpm: Int, measuredAtMs: Long, nowElapsed: Long) {
        lastSampleElapsedMs = nowElapsed
        WatchPrefs.recordHeartRate(applicationContext, bpm, measuredAtMs)
        if (!WatchPrefs.state.value.sharingEnabled) return

        if (nowElapsed - lastUploadElapsedMs < TARGET_UPLOAD_INTERVAL_MS) return
        lastUploadElapsedMs = nowElapsed

        scope.launch {
            DirectVercelUploader.uploadLatest(applicationContext)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        WatchPrefs.initialize(applicationContext)

        if (intent?.action == ACTION_STOP) {
            stopActiveStreaming()
            return START_NOT_STICKY
        }

        val hasBodySensors = ContextCompat.checkSelfPermission(
            applicationContext,
            Manifest.permission.BODY_SENSORS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasBodySensors) {
            WatchPrefs.recordSyncOutcome(applicationContext, "Grant sensor permission", false)
            stopSelf()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        runCatching {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), fgType)
        }.onFailure {
            WatchPrefs.recordSyncOutcome(applicationContext, "Foreground start blocked", false)
            stopSelf()
            return START_NOT_STICKY
        }
        WatchPrefs.setMode(WatchSensorMode.ACTIVE_FIVE_SECOND)
        acquireBoundedWakeLock()

        if (!measureRegistered && !fallbackSensorRegistered) {
            lastSampleElapsedMs = SystemClock.elapsedRealtime()
            scope.launch {
                val supportsMeasure = runCatching {
                    val caps = measureClient.getCapabilitiesAsync().await()
                    DataType.HEART_RATE_BPM in caps.supportedDataTypesMeasure
                }.getOrDefault(false)

                if (supportsMeasure) {
                    measureClient.registerMeasureCallback(DataType.HEART_RATE_BPM, measureCallback)
                    measureRegistered = true
                } else {
                    registerHardwareSensorFallback()
                }
            }
        }

        startScreenOffWatchdog()

        return START_STICKY
    }

    /**
     * Wear OS suspends `MeasureClient` callbacks ~1–2 min after the watch screen turns off.
     * If samples stall for >12s while Active mode is running, attach direct `SensorManager`
     * optical HR so ~5s streaming continues while the screen is dark.
     */
    private fun startScreenOffWatchdog() {
        if (watchdogJob?.isActive == true) return
        watchdogJob = scope.launch {
            while (isActive) {
                delay(10_000L)
                val idleMs = SystemClock.elapsedRealtime() - lastSampleElapsedMs
                if (!fallbackSensorRegistered && idleMs >= SCREEN_OFF_FALLBACK_IDLE_MS) {
                    registerHardwareSensorFallback()
                }
            }
        }
    }

    private fun registerHardwareSensorFallback() {
        if (fallbackSensorRegistered) return
        val hrSensor = sensorManager.getDefaultSensor(Sensor.TYPE_HEART_RATE)
        if (hrSensor != null) {
            val ok = sensorManager.registerListener(
                fallbackSensorListener,
                hrSensor,
                SensorManager.SENSOR_DELAY_NORMAL,
                mainHandler
            )
            fallbackSensorRegistered = ok
        } else if (!measureRegistered) {
            WatchPrefs.recordSyncOutcome(
                applicationContext,
                "HR sensor unavailable",
                false
            )
        }
    }

    private fun acquireBoundedWakeLock() {
        val existing = wakeLock
        if (existing?.isHeld == true) return
        val wl = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "pulse:ActiveHeartRateWakeLock"
        ).apply {
            setReferenceCounted(false)
            acquire(MAX_ACTIVE_WAKELOCK_MS)
        }
        wakeLock = wl
    }

    private fun releaseWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        }
        wakeLock = null
    }

    private fun stopActiveStreaming() {
        unregisterSensors()
        if (WatchPrefs.state.value.mode == WatchSensorMode.ACTIVE_FIVE_SECOND) {
            WatchPrefs.setMode(WatchSensorMode.OFF)
        }
        CoroutineScope(Dispatchers.IO).launch {
            DirectVercelUploader.uploadLatest(applicationContext, force = true)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun unregisterSensors() {
        watchdogJob?.cancel()
        watchdogJob = null
        if (measureRegistered) {
            measureRegistered = false
            measureClient.unregisterMeasureCallbackAsync(DataType.HEART_RATE_BPM, measureCallback)
        }
        if (fallbackSensorRegistered) {
            fallbackSensorRegistered = false
            sensorManager.unregisterListener(fallbackSensorListener)
        }
        releaseWakeLock()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Pulse Direct Watch Sync",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, ActiveHeartRateService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE
        )

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Pulse Live (~5s)")
            .setContentText("Uploading directly to Vercel")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentIntent(openIntent)
            .addAction(Notification.Action.Builder(null, "Stop", stopIntent).build())
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        unregisterSensors()
        if (WatchPrefs.state.value.mode == WatchSensorMode.ACTIVE_FIVE_SECOND) {
            WatchPrefs.setMode(WatchSensorMode.OFF)
        }
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "pulse_watch_direct_live"
        private const val NOTIFICATION_ID = 6101
        private const val TARGET_UPLOAD_INTERVAL_MS = 4_800L
        private const val SCREEN_OFF_FALLBACK_IDLE_MS = 12_000L
        private const val MAX_ACTIVE_WAKELOCK_MS = 60 * 60 * 1_000L // 60-min battery safety cap

        const val ACTION_START = "com.pulse.wear.START_ACTIVE"
        const val ACTION_STOP = "com.pulse.wear.STOP_ACTIVE"

        fun start(context: Context) {
            val appCtx = context.applicationContext
            ContextCompat.startForegroundService(
                appCtx,
                Intent(appCtx, ActiveHeartRateService::class.java).setAction(ACTION_START)
            )
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            appCtx.stopService(Intent(appCtx, ActiveHeartRateService::class.java))
        }
    }
}
