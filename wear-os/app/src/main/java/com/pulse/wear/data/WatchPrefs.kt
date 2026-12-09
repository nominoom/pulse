package com.pulse.wear.data

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.BatteryManager
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.pulse.wear.BuildConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.roundToInt

enum class WatchSensorMode {
    OFF,
    PASSIVE_BACKGROUND,
    ACTIVE_FIVE_SECOND
}

data class WatchLiveState(
    val sharingEnabled: Boolean = true,
    val mode: WatchSensorMode = WatchSensorMode.OFF,
    val shareHeartRate: Boolean = true,
    val shareDailySteps: Boolean = false,
    val shareDailyCalories: Boolean = false,
    val shareWatchBattery: Boolean = true,
    val latestBpm: Int? = null,
    val latestBpmTimeMs: Long = 0L,
    val latestSteps: Int? = null,
    val latestStepsTimeMs: Long = 0L,
    val latestCaloriesKcal: Int? = null,
    val latestCaloriesTimeMs: Long = 0L,
    val latestBatteryPercent: Int? = null,
    val latestBatteryTimeMs: Long = 0L,
    val syncStatus: String = "Ready",
    val lastSyncedEpochMs: Long = 0L,
    val apiBaseUrl: String = ""
)

/**
 * Encrypted on-watch storage (AES-256-GCM) for Vercel endpoint, sync secret,
 * sharing kill switch, individual metric toggles, and latest real sensor readings.
 */
object WatchPrefs {

    private const val PREF_FILE = "pulse_watch_direct_prefs"

    private const val KEY_API_URL = "api_base_url"
    private const val KEY_SYNC_TOKEN = "sync_auth_token"
    private const val KEY_SHARING_ENABLED = "sharing_enabled"
    private const val KEY_SHARE_HR = "share_hr"
    private const val KEY_SHARE_STEPS = "share_steps"
    private const val KEY_SHARE_CALORIES = "share_calories"
    private const val KEY_SHARE_BATTERY = "share_watch_battery"

    private const val KEY_BPM = "latest_bpm"
    private const val KEY_BPM_MS = "latest_bpm_ms"
    private const val KEY_STEPS = "latest_steps"
    private const val KEY_STEPS_MS = "latest_steps_ms"
    private const val KEY_CALORIES = "latest_calories"
    private const val KEY_CALORIES_MS = "latest_calories_ms"
    private const val KEY_BATTERY = "latest_battery"
    private const val KEY_BATTERY_MS = "latest_battery_ms"
    private const val KEY_LAST_SYNC_MS = "last_sync_ms"
    private const val KEY_STATUS = "sync_status"

    @Volatile
    private var prefsInstance: SharedPreferences? = null

    private val _state = MutableStateFlow(WatchLiveState())
    val state: StateFlow<WatchLiveState> = _state.asStateFlow()

    private fun prefs(context: Context): SharedPreferences {
        prefsInstance?.let { return it }
        synchronized(this) {
            prefsInstance?.let { return it }
            val appCtx = context.applicationContext
            val masterKey = MasterKey.Builder(appCtx)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val created = EncryptedSharedPreferences.create(
                appCtx,
                PREF_FILE,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            prefsInstance = created
            return created
        }
    }

    fun initialize(context: Context) {
        val p = prefs(context)

        // Auto-populate from local.properties BuildConfig when unset or placeholder
        val savedUrl = p.getString(KEY_API_URL, "").orEmpty().trim()
        val buildUrl = BuildConfig.DEFAULT_API_BASE_URL.trim().trimEnd('/')
        if ((savedUrl.isEmpty() || savedUrl.contains("your-site.vercel.app")) &&
            buildUrl.isNotEmpty() && !buildUrl.contains("your-site.vercel.app")
        ) {
            p.edit().putString(KEY_API_URL, buildUrl).apply()
        } else if (savedUrl.isEmpty() && buildUrl.isNotEmpty()) {
            p.edit().putString(KEY_API_URL, buildUrl).apply()
        }

        val savedToken = p.getString(KEY_SYNC_TOKEN, "").orEmpty().trim()
        val buildToken = BuildConfig.DEFAULT_SYNC_SECRET.trim()
        if (savedToken.isEmpty() && buildToken.isNotEmpty()) {
            p.edit().putString(KEY_SYNC_TOKEN, buildToken).apply()
        }

        refreshWatchBattery(context)
        refreshFlow(p)
    }

    fun getApiBaseUrl(context: Context): String =
        prefs(context).getString(KEY_API_URL, BuildConfig.DEFAULT_API_BASE_URL)
            .orEmpty()
            .trim()
            .trimEnd('/')

    fun getSyncToken(context: Context): String =
        prefs(context).getString(KEY_SYNC_TOKEN, BuildConfig.DEFAULT_SYNC_SECRET)
            .orEmpty()
            .trim()

    fun setCredentials(context: Context, apiUrl: String?, syncToken: String?) {
        val p = prefs(context)
        val editor = p.edit()
        if (!apiUrl.isNullOrBlank()) {
            editor.putString(KEY_API_URL, apiUrl.trim().trimEnd('/'))
        }
        if (!syncToken.isNullOrBlank()) {
            editor.putString(KEY_SYNC_TOKEN, syncToken.trim())
        }
        editor.apply()
        refreshWatchBattery(context)
        refreshFlow(p)
    }

    fun setSharingEnabled(context: Context, enabled: Boolean) {
        val p = prefs(context)
        p.edit().putBoolean(KEY_SHARING_ENABLED, enabled).apply()
        refreshWatchBattery(context)
        refreshFlow(p)
    }

    fun setMetricEnabled(context: Context, metric: String, enabled: Boolean) {
        val p = prefs(context)
        val key = when (metric) {
            "heartRate" -> KEY_SHARE_HR
            "dailySteps" -> KEY_SHARE_STEPS
            "dailyCalories" -> KEY_SHARE_CALORIES
            "watchBattery" -> KEY_SHARE_BATTERY
            else -> return
        }
        p.edit().putBoolean(key, enabled).apply()
        refreshWatchBattery(context)
        refreshFlow(p)
    }

    fun setMode(mode: WatchSensorMode) {
        _state.value = _state.value.copy(mode = mode)
    }

    @Synchronized
    fun refreshWatchBattery(context: Context, forceTimestamp: Boolean = false): Int? {
        val appCtx = context.applicationContext
        val bm = appCtx.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val capacity = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        val percent = if (capacity in 0..100) {
            capacity
        } else {
            val sticky = runCatching {
                appCtx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            }.getOrNull()
            val level = sticky?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = sticky?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            if (level >= 0 && scale > 0) {
                ((level * 100f) / scale).roundToInt().coerceIn(0, 100)
            } else {
                null
            }
        }

        if (percent != null) {
            val p = prefs(appCtx)
            val prevPercent = p.getInt(KEY_BATTERY, -1)
            val prevMs = p.getLong(KEY_BATTERY_MS, 0L)
            val nowMs = System.currentTimeMillis()
            // Only advance timestamp when % changes or every 60s so payload deduplication stays effective
            if (forceTimestamp || percent != prevPercent || nowMs - prevMs >= 60_000L) {
                p.edit()
                    .putInt(KEY_BATTERY, percent)
                    .putLong(KEY_BATTERY_MS, nowMs)
                    .apply()
                refreshFlow(p)
            }
        }
        return percent
    }

    @Synchronized
    fun recordHeartRate(context: Context, bpm: Int, measuredAtMs: Long): Boolean {
        if (bpm !in 25..250 || measuredAtMs <= 0L) return false
        val p = prefs(context)
        if (measuredAtMs < p.getLong(KEY_BPM_MS, 0L)) return false
        p.edit().putInt(KEY_BPM, bpm).putLong(KEY_BPM_MS, measuredAtMs).apply()
        refreshFlow(p)
        return true
    }

    @Synchronized
    fun recordDailySteps(context: Context, steps: Int, measuredAtMs: Long): Boolean {
        if (steps !in 0..250_000 || measuredAtMs <= 0L) return false
        val p = prefs(context)
        p.edit().putInt(KEY_STEPS, steps).putLong(KEY_STEPS_MS, measuredAtMs).apply()
        refreshFlow(p)
        return true
    }

    @Synchronized
    fun recordDailyCalories(context: Context, caloriesKcal: Int, measuredAtMs: Long): Boolean {
        if (caloriesKcal !in 0..30_000 || measuredAtMs <= 0L) return false
        val p = prefs(context)
        p.edit().putInt(KEY_CALORIES, caloriesKcal).putLong(KEY_CALORIES_MS, measuredAtMs).apply()
        refreshFlow(p)
        return true
    }

    fun recordSyncOutcome(context: Context, status: String, succeeded: Boolean) {
        val p = prefs(context)
        val editor = p.edit().putString(KEY_STATUS, status)
        if (succeeded) {
            editor.putLong(KEY_LAST_SYNC_MS, System.currentTimeMillis())
        }
        editor.apply()
        refreshWatchBattery(context)
        refreshFlow(p)
    }

    private fun refreshFlow(p: SharedPreferences) {
        val bpm = p.getInt(KEY_BPM, -1).takeIf { it in 25..250 }
        val steps = p.getInt(KEY_STEPS, -1).takeIf { it >= 0 }
        val cals = p.getInt(KEY_CALORIES, -1).takeIf { it >= 0 }
        val bat = p.getInt(KEY_BATTERY, -1).takeIf { it in 0..100 }

        _state.value = _state.value.copy(
            sharingEnabled = p.getBoolean(KEY_SHARING_ENABLED, true),
            shareHeartRate = p.getBoolean(KEY_SHARE_HR, true),
            shareDailySteps = p.getBoolean(KEY_SHARE_STEPS, false),
            shareDailyCalories = p.getBoolean(KEY_SHARE_CALORIES, false),
            shareWatchBattery = p.getBoolean(KEY_SHARE_BATTERY, true),
            latestBpm = bpm,
            latestBpmTimeMs = p.getLong(KEY_BPM_MS, 0L),
            latestSteps = steps,
            latestStepsTimeMs = p.getLong(KEY_STEPS_MS, 0L),
            latestCaloriesKcal = cals,
            latestCaloriesTimeMs = p.getLong(KEY_CALORIES_MS, 0L),
            latestBatteryPercent = bat,
            latestBatteryTimeMs = p.getLong(KEY_BATTERY_MS, 0L),
            syncStatus = p.getString(KEY_STATUS, "Ready").orEmpty(),
            lastSyncedEpochMs = p.getLong(KEY_LAST_SYNC_MS, 0L),
            apiBaseUrl = p.getString(KEY_API_URL, BuildConfig.DEFAULT_API_BASE_URL).orEmpty()
        )
    }
}
