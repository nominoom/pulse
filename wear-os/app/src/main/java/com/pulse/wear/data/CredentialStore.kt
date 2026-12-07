package com.pulse.wear.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.pulse.wear.BuildConfig

/**
 * Stores device credentials and sync parameters inside AES-256-GCM EncryptedSharedPreferences.
 * Device authentication tokens are never logged or written to unencrypted storage.
 */
class CredentialStore(context: Context) {

    private val masterKey = MasterKey.Builder(context.applicationContext)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context.applicationContext,
        "pulse_secure_credentials",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    var apiBaseUrl: String
        get() = prefs.getString(KEY_API_BASE_URL, BuildConfig.DEFAULT_API_BASE_URL)
            ?.trimEnd('/')
            ?: BuildConfig.DEFAULT_API_BASE_URL.trimEnd('/')
        set(value) {
            val normalized = value.trim().trimEnd('/')
            require(normalized.startsWith("https://")) {
                "Pulse requires an HTTPS Vercel endpoint."
            }
            prefs.edit().putString(KEY_API_BASE_URL, normalized).apply()
        }

    var deviceToken: String?
        get() = prefs.getString(KEY_DEVICE_TOKEN, null)
        private set(value) {
            prefs.edit().putString(KEY_DEVICE_TOKEN, value).apply()
        }

    var deviceId: String?
        get() = prefs.getString(KEY_DEVICE_ID, null)
        private set(value) {
            prefs.edit().putString(KEY_DEVICE_ID, value).apply()
        }

    var deviceName: String
        get() = prefs.getString(KEY_DEVICE_NAME, "Google Pixel Watch") ?: "Google Pixel Watch"
        private set(value) {
            prefs.edit().putString(KEY_DEVICE_NAME, value).apply()
        }

    var uploadIntervalMs: Long
        get() = prefs.getLong(KEY_UPLOAD_INTERVAL_MS, DEFAULT_UPLOAD_INTERVAL_MS)
        set(value) {
            prefs.edit().putLong(KEY_UPLOAD_INTERVAL_MS, value.coerceIn(1_000L, 300_000L)).apply()
        }

    var highFreqIntervalMs: Long
        get() = prefs.getLong(KEY_HIGH_FREQ_INTERVAL_MS, 1_500L)
        set(value) {
            prefs.edit().putLong(KEY_HIGH_FREQ_INTERVAL_MS, value.coerceIn(1_000L, 10_000L)).apply()
        }

    var suspendUntilEpochMs: Long
        get() = prefs.getLong(KEY_SUSPEND_UNTIL_MS, 0L)
        set(value) {
            prefs.edit().putLong(KEY_SUSPEND_UNTIL_MS, value).apply()
        }

    val isPaired: Boolean
        get() = !deviceToken.isNullOrBlank()

    fun savePairedDevice(
        baseUrl: String,
        id: String,
        name: String,
        token: String,
        initialIntervalMs: Long,
        initialHighFreqMs: Long
    ) {
        apiBaseUrl = baseUrl
        deviceId = id
        deviceName = name
        deviceToken = token
        uploadIntervalMs = initialIntervalMs
        highFreqIntervalMs = initialHighFreqMs
        suspendUntilEpochMs = 0L
    }

    fun clearPairing() {
        prefs.edit()
            .remove(KEY_DEVICE_TOKEN)
            .remove(KEY_DEVICE_ID)
            .putLong(KEY_SUSPEND_UNTIL_MS, 0L)
            .apply()
    }

    companion object {
        const val DEFAULT_UPLOAD_INTERVAL_MS = 5_000L
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_DEVICE_TOKEN = "device_token"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_UPLOAD_INTERVAL_MS = "upload_interval_ms"
        private const val KEY_HIGH_FREQ_INTERVAL_MS = "high_freq_interval_ms"
        private const val KEY_SUSPEND_UNTIL_MS = "suspend_until_ms"
    }
}
