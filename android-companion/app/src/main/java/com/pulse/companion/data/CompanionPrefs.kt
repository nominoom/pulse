package com.pulse.companion.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.pulse.companion.BuildConfig

data class MetricSharingConfig(
    val heartRate: Boolean,
    val restingHeartRate: Boolean,
    val dailySteps: Boolean,
    val dailyCalories: Boolean,
    val sleepDuration: Boolean,
    val hrv: Boolean,
    val spo2: Boolean
)

data class CachedWearHeartRate(
    val bpm: Int,
    val measuredAtEpochMs: Long
)

/**
 * Stores API endpoint, encrypted sync secret (AES-256-GCM), public sharing kill switch,
 * individual metric sharing toggles, and latest server connection diagnostics.
 */
class CompanionPrefs(context: Context) {

    private val appContext = context.applicationContext

    private val encryptedPrefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        EncryptedSharedPreferences.create(
            appContext,
            "pulse_companion_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    var apiBaseUrl: String
        get() {
            val saved = encryptedPrefs.getString(KEY_API_BASE_URL, "")
                ?.trim()
                ?.trimEnd('/')
                .orEmpty()
            val fallback = BuildConfig.DEFAULT_API_BASE_URL.trim().trimEnd('/')
            return if (saved.isEmpty() || (saved.contains("your-site.vercel.app") && !fallback.contains("your-site.vercel.app"))) {
                fallback
            } else {
                saved
            }
        }
        set(value) {
            encryptedPrefs.edit().putString(KEY_API_BASE_URL, value.trim().trimEnd('/')).apply()
        }

    var syncAuthToken: String
        get() {
            val saved = encryptedPrefs.getString(KEY_SYNC_AUTH_TOKEN, "").orEmpty().trim()
            return saved.ifEmpty { BuildConfig.DEFAULT_SYNC_SECRET.trim() }
        }
        set(value) {
            encryptedPrefs.edit().putString(KEY_SYNC_AUTH_TOKEN, value.trim()).apply()
        }

    var sharingEnabled: Boolean
        get() = encryptedPrefs.getBoolean(KEY_SHARING_ENABLED, false)
        set(value) {
            encryptedPrefs.edit().putBoolean(KEY_SHARING_ENABLED, value).apply()
        }

    var activeSyncEnabled: Boolean
        get() = encryptedPrefs.getBoolean(KEY_ACTIVE_SYNC_ENABLED, false)
        set(value) {
            encryptedPrefs.edit().putBoolean(KEY_ACTIVE_SYNC_ENABLED, value).apply()
        }

    fun getMetricSharingConfig(): MetricSharingConfig = MetricSharingConfig(
        heartRate = encryptedPrefs.getBoolean(KEY_SHARE_HR, true),
        restingHeartRate = encryptedPrefs.getBoolean(KEY_SHARE_RHR, false),
        dailySteps = encryptedPrefs.getBoolean(KEY_SHARE_STEPS, false),
        dailyCalories = encryptedPrefs.getBoolean(KEY_SHARE_CALORIES, false),
        sleepDuration = encryptedPrefs.getBoolean(KEY_SHARE_SLEEP, false),
        hrv = encryptedPrefs.getBoolean(KEY_SHARE_HRV, false),
        spo2 = encryptedPrefs.getBoolean(KEY_SHARE_SPO2, false)
    )

    fun setMetricEnabled(metricKey: String, enabled: Boolean) {
        val prefKey = when (metricKey) {
            "heartRate" -> KEY_SHARE_HR
            "restingHeartRate" -> KEY_SHARE_RHR
            "dailySteps" -> KEY_SHARE_STEPS
            "dailyCalories" -> KEY_SHARE_CALORIES
            "sleepDuration" -> KEY_SHARE_SLEEP
            "hrv" -> KEY_SHARE_HRV
            "spo2" -> KEY_SHARE_SPO2
            else -> return
        }
        encryptedPrefs.edit().putBoolean(prefKey, enabled).apply()
    }

    var serverStatusText: String
        get() = encryptedPrefs.getString(KEY_SERVER_STATUS, "Not synced yet").orEmpty()
        set(value) {
            encryptedPrefs.edit().putString(KEY_SERVER_STATUS, value).apply()
        }

    var lastSuccessfulSyncEpochMs: Long
        get() = encryptedPrefs.getLong(KEY_LAST_SYNC_MS, 0L)
        set(value) {
            encryptedPrefs.edit().putLong(KEY_LAST_SYNC_MS, value).apply()
        }

    var lastWearUploadEpochMs: Long
        get() = encryptedPrefs.getLong(KEY_LAST_WEAR_UPLOAD_MS, 0L)
        set(value) {
            encryptedPrefs.edit().putLong(KEY_LAST_WEAR_UPLOAD_MS, value).apply()
        }

    /**
     * Records a live heart-rate sample received via Wear OS Data Layer only if it is
     * newer than any previously received sample.
     */
    @Synchronized
    fun recordWearHeartRateIfNewer(bpm: Int, measuredAtEpochMs: Long): Boolean {
        if (bpm !in 25..250 || measuredAtEpochMs <= 0L) return false
        val existingMs = encryptedPrefs.getLong(KEY_WEAR_HR_TIME_MS, 0L)
        if (measuredAtEpochMs < existingMs) return false
        encryptedPrefs.edit()
            .putInt(KEY_WEAR_HR_BPM, bpm)
            .putLong(KEY_WEAR_HR_TIME_MS, measuredAtEpochMs)
            .apply()
        return true
    }

    fun getCachedWearHeartRate(): CachedWearHeartRate? {
        val bpm = encryptedPrefs.getInt(KEY_WEAR_HR_BPM, -1)
        val ts = encryptedPrefs.getLong(KEY_WEAR_HR_TIME_MS, 0L)
        return if (bpm in 25..250 && ts > 0L) CachedWearHeartRate(bpm, ts) else null
    }

    companion object {
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_SYNC_AUTH_TOKEN = "sync_auth_token"
        private const val KEY_SHARING_ENABLED = "sharing_enabled"
        private const val KEY_ACTIVE_SYNC_ENABLED = "active_sync_enabled"

        private const val KEY_SHARE_HR = "share_heart_rate"
        private const val KEY_SHARE_RHR = "share_resting_heart_rate"
        private const val KEY_SHARE_STEPS = "share_daily_steps"
        private const val KEY_SHARE_CALORIES = "share_daily_calories"
        private const val KEY_SHARE_SLEEP = "share_sleep_duration"
        private const val KEY_SHARE_HRV = "share_hrv"
        private const val KEY_SHARE_SPO2 = "share_spo2"

        private const val KEY_SERVER_STATUS = "server_status_text"
        private const val KEY_LAST_SYNC_MS = "last_successful_sync_ms"
        private const val KEY_LAST_WEAR_UPLOAD_MS = "last_wear_upload_ms"
        private const val KEY_WEAR_HR_BPM = "wear_hr_bpm"
        private const val KEY_WEAR_HR_TIME_MS = "wear_hr_time_ms"
    }
}
