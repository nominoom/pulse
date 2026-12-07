package com.pulse.companion.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.pulse.companion.data.CompanionPrefs
import com.pulse.companion.network.HealthApiUploader
import java.util.concurrent.TimeUnit

/**
 * Battery-efficient WorkManager background job running every 15 minutes when
 * public sharing is enabled and the phone has network connectivity.
 */
class HealthSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = CompanionPrefs(applicationContext)
        if (!prefs.sharingEnabled) {
            return Result.success()
        }
        val outcome = HealthApiUploader(applicationContext).syncNow()
        return if (outcome.success) Result.success() else Result.retry()
    }

    companion object {
        private const val WORK_NAME = "pulse_periodic_health_sync"

        fun updateSchedule(context: Context, sharingEnabled: Boolean) {
            val workManager = WorkManager.getInstance(context.applicationContext)
            if (!sharingEnabled) {
                workManager.cancelUniqueWork(WORK_NAME)
                return
            }

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build()

            val request = PeriodicWorkRequestBuilder<HealthSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()

            workManager.enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }
    }
}
