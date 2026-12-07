package com.pulse.companion.sync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.wearable.Wearable
import com.pulse.companion.MainActivity
import com.pulse.companion.data.CompanionPrefs
import com.pulse.companion.network.HealthApiUploader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

/**
 * Optional user-initiated active synchronization service targeting 5-second updates.
 * Also notifies the optional Wear OS app over Wear Data Layer to start/stop MeasureClient.
 */
class ActiveSyncService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var loopJob: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopActiveSync()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), fgType)

        val prefs = CompanionPrefs(applicationContext)
        prefs.activeSyncEnabled = true

        notifyPairedWatch("start_active")

        if (loopJob?.isActive != true) {
            loopJob = scope.launch {
                val uploader = HealthApiUploader(applicationContext)
                while (isActive && prefs.sharingEnabled && prefs.activeSyncEnabled) {
                    uploader.syncNow()
                    delay(5_000L)
                }
                stopActiveSync()
            }
        }

        return START_STICKY
    }

    private fun stopActiveSync() {
        val prefs = CompanionPrefs(applicationContext)
        prefs.activeSyncEnabled = false
        loopJob?.cancel()
        notifyPairedWatch("stop_active")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun notifyPairedWatch(command: String) {
        scope.launch {
            runCatching {
                val nodes = Wearable.getNodeClient(applicationContext).connectedNodes.await()
                val msgClient = Wearable.getMessageClient(applicationContext)
                val payload = command.encodeToByteArray()
                for (node in nodes) {
                    msgClient.sendMessage(node.id, "/pulse/control", payload).await()
                }
            }
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Active Live Health Sync",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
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
            Intent(this, ActiveSyncService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE
        )

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Pulse Active Sync (5s target)")
            .setContentText("Syncing live health stats to your website")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentIntent(openIntent)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Stop",
                    stopIntent
                ).build()
            )
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        val prefs = CompanionPrefs(applicationContext)
        prefs.activeSyncEnabled = false
        loopJob?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "pulse_active_sync"
        private const val NOTIFICATION_ID = 4101
        const val ACTION_START = "com.pulse.companion.ACTIVE_START"
        const val ACTION_STOP = "com.pulse.companion.ACTIVE_STOP"

        fun setRunning(context: Context, enabled: Boolean) {
            val appCtx = context.applicationContext
            if (enabled) {
                ContextCompat.startForegroundService(
                    appCtx,
                    Intent(appCtx, ActiveSyncService::class.java).setAction(ACTION_START)
                )
            } else {
                appCtx.stopService(Intent(appCtx, ActiveSyncService::class.java))
            }
        }
    }
}
