package com.pulse.wear.health

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.health.services.client.HealthServices
import androidx.health.services.client.MeasureCallback
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import androidx.health.services.client.data.HeartRateAccuracy
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.pulse.wear.MainActivity
import com.pulse.wear.PulseApplication
import com.pulse.wear.data.WearMonitoringMode
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch

/**
 * Foreground Health Service utilizing Android Health Services MeasureClient
 * to collect continuous high-rate heart rate measurements on Google Pixel Watch.
 */
class ActiveHeartRateService : LifecycleService() {

    private val measureClient by lazy {
        HealthServices.getClient(this).measureClient
    }

    private var currentMode: WearMonitoringMode = WearMonitoringMode.ACTIVE
    private var callbackRegistered = false
    private var highFreqRevertJob: Job? = null

    private val heartRateCallback = object : MeasureCallback {
        override fun onAvailabilityChanged(
            dataType: DeltaDataType<*, *>,
            availability: Availability
        ) {
            // Sensor availability updates handled transparently
        }

        override fun onDataReceived(data: DataPointContainer) {
            val app = application as PulseApplication
            val points = data.getData(DataType.HEART_RATE_BPM)
            for (point in points) {
                val bpm = point.value.toInt()
                if (bpm in 20..260) {
                    val accuracyLabel = mapAccuracy(point.accuracy as? HeartRateAccuracy)
                    app.syncEngine.onNewSensorMeasurement(
                        bpm = bpm,
                        accuracy = accuracyLabel,
                        mode = currentMode
                    )
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)

        if (intent?.action == ACTION_STOP) {
            stopActiveMeasurement()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val requestedMode = intent?.getStringExtra(EXTRA_MODE)
            ?.let { raw -> WearMonitoringMode.entries.firstOrNull { it.wireValue == raw } }
            ?: WearMonitoringMode.ACTIVE

        currentMode = requestedMode
        (application as PulseApplication).syncEngine.updateMonitoringMode(currentMode)

        ensureNotificationChannel()
        startForeground(NOTIFICATION_ID, buildForegroundNotification())

        if (!callbackRegistered) {
            measureClient.registerMeasureCallback(DataType.HEART_RATE_BPM, heartRateCallback)
            callbackRegistered = true
        }

        // Temporary high-frequency mode automatically reverts to standard 5s Active mode after 15m
        highFreqRevertJob?.cancel()
        if (currentMode == WearMonitoringMode.HIGH_FREQUENCY) {
            highFreqRevertJob = lifecycleScope.launch {
                delay(15 * 60_000L)
                currentMode = WearMonitoringMode.ACTIVE
                (application as PulseApplication).syncEngine.updateMonitoringMode(
                    WearMonitoringMode.ACTIVE
                )
            }
        }

        return START_STICKY
    }

    override fun onDestroy() {
        stopActiveMeasurement()
        super.onDestroy()
    }

    private fun stopActiveMeasurement() {
        highFreqRevertJob?.cancel()
        if (callbackRegistered) {
            lifecycleScope.launch {
                runCatching {
                    measureClient.unregisterMeasureCallbackAsync(
                        DataType.HEART_RATE_BPM,
                        heartRateCallback
                    ).await()
                }
            }
            callbackRegistered = false
        }
    }

    private fun ensureNotificationChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Pulse Active Heart Rate",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Continuous heart rate telemetry buffered in 5-second batches"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildForegroundNotification(): Notification {
        val launchIntent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Pulse Monitoring Active")
            .setContentText(
                if (currentMode == WearMonitoringMode.HIGH_FREQUENCY)
                    "High-frequency burst (15m auto-revert)"
                else
                    "Buffering & syncing over HTTPS"
            )
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "pulse_active_hr_channel"
        private const val NOTIFICATION_ID = 2101
        const val ACTION_START = "com.pulse.wear.ACTION_START_ACTIVE"
        const val ACTION_STOP = "com.pulse.wear.ACTION_STOP_ACTIVE"
        const val EXTRA_MODE = "extra_monitoring_mode"

        fun mapAccuracy(accuracy: HeartRateAccuracy?): String {
            return when (accuracy?.sensorStatus) {
                HeartRateAccuracy.SensorStatus.ACCURACY_HIGH -> "high"
                HeartRateAccuracy.SensorStatus.ACCURACY_MEDIUM -> "medium"
                HeartRateAccuracy.SensorStatus.ACCURACY_LOW -> "low"
                HeartRateAccuracy.SensorStatus.NO_CONTACT,
                HeartRateAccuracy.SensorStatus.UNRELIABLE -> "unreliable"
                else -> "unknown"
            }
        }
    }
}
