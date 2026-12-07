package com.pulse.companion.wear.health

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.health.services.client.HealthServices
import androidx.health.services.client.MeasureCallback
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import com.pulse.companion.wear.datalayer.PhoneRelayClient
import com.pulse.companion.wear.datalayer.WatchMonitorMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import java.time.Instant
import kotlin.math.roundToInt

/**
 * Uses Android Health Services `MeasureClient` for active heart-rate measurements,
 * relaying readings via Wear OS Data Layer at a ~5-second target cadence without
 * interfering with native Pixel Watch / Fitbit health tracking.
 */
class ActiveHeartRateService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val measureClient by lazy {
        HealthServices.getClient(applicationContext).measureClient
    }
    private var registered = false
    private var lastRelayElapsedMs = 0L

    private val callback = object : MeasureCallback {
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
            if (nowElapsed - lastRelayElapsedMs < TARGET_RELAY_INTERVAL_MS) return
            lastRelayElapsedMs = nowElapsed

            val bootInstant = Instant.now().minusMillis(nowElapsed)
            val measuredAtMs = latest.getTimeInstant(bootInstant).toEpochMilli()

            scope.launch {
                PhoneRelayClient.sendHeartRateToPhone(
                    context = applicationContext,
                    bpm = bpm,
                    measuredAtEpochMs = measuredAtMs
                )
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopMeasurement()
            return START_NOT_STICKY
        }

        ensureChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        PhoneRelayClient.updateMode(WatchMonitorMode.ACTIVE_FIVE_SECOND)

        if (!registered) {
            measureClient.registerMeasureCallback(DataType.HEART_RATE_BPM, callback)
            registered = true
        }

        return START_STICKY
    }

    private fun stopMeasurement() {
        if (registered) {
            registered = false
            scope.launch {
                runCatching {
                    measureClient.unregisterMeasureCallbackAsync(DataType.HEART_RATE_BPM, callback)
                        .await()
                }
            }
        }
        if (PhoneRelayClient.state.value.mode == WatchMonitorMode.ACTIVE_FIVE_SECOND) {
            PhoneRelayClient.updateMode(WatchMonitorMode.OFF)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Pulse Active Heart Rate",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Pulse Active (5s target)")
            .setContentText("Relaying heart rate to paired Pixel phone")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        if (registered) {
            measureClient.unregisterMeasureCallbackAsync(DataType.HEART_RATE_BPM, callback)
            registered = false
        }
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "pulse_wear_active_hr"
        private const val NOTIFICATION_ID = 5201
        private const val TARGET_RELAY_INTERVAL_MS = 4_800L

        const val ACTION_START = "com.pulse.companion.wear.START_ACTIVE"
        const val ACTION_STOP = "com.pulse.companion.wear.STOP_ACTIVE"

        fun start(context: Context) {
            val appCtx = context.applicationContext
            ContextCompat.startForegroundService(
                appCtx,
                Intent(appCtx, ActiveHeartRateService::class.java).setAction(ACTION_START)
            )
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            appCtx.startService(
                Intent(appCtx, ActiveHeartRateService::class.java).setAction(ACTION_STOP)
            )
        }
    }
}
