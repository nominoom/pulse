package com.pulse.wear

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Switch
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.ToggleChip
import com.pulse.wear.data.WatchPrefs
import com.pulse.wear.data.WatchSensorMode
import com.pulse.wear.health.ActiveHeartRateService
import com.pulse.wear.health.PassiveHeartRateService
import com.pulse.wear.network.DirectVercelUploader
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WatchPrefs.initialize(applicationContext)
        applyIntentConfigIfPresent(intent)

        setContent {
            MaterialTheme {
                DirectWatchScreen(
                    hasForegroundSensorPermission = {
                        ContextCompat.checkSelfPermission(
                            this,
                            Manifest.permission.BODY_SENSORS
                        ) == PackageManager.PERMISSION_GRANTED
                    },
                    hasBackgroundSensorPermission = {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                            true
                        } else {
                            ContextCompat.checkSelfPermission(
                                this,
                                Manifest.permission.BODY_SENSORS_BACKGROUND
                            ) == PackageManager.PERMISSION_GRANTED
                        }
                    },
                    onSetSharing = { enabled ->
                        WatchPrefs.setSharingEnabled(applicationContext, enabled)
                        if (!enabled) {
                            ActiveHeartRateService.stop(applicationContext)
                            PassiveHeartRateService.setEnabled(applicationContext, false)
                        }
                        DirectVercelUploader.uploadLatest(applicationContext, force = true)
                    },
                    onSelectMode = { mode ->
                        when (mode) {
                            WatchSensorMode.ACTIVE_FIVE_SECOND -> {
                                PassiveHeartRateService.setEnabled(applicationContext, false)
                                ActiveHeartRateService.start(applicationContext)
                            }
                            WatchSensorMode.PASSIVE_BACKGROUND -> {
                                ActiveHeartRateService.stop(applicationContext)
                                PassiveHeartRateService.setEnabled(applicationContext, true)
                            }
                            WatchSensorMode.OFF -> {
                                ActiveHeartRateService.stop(applicationContext)
                                PassiveHeartRateService.setEnabled(applicationContext, false)
                            }
                        }
                    },
                    onToggleMetric = { key, enabled ->
                        WatchPrefs.setMetricEnabled(applicationContext, key, enabled)
                        if (WatchPrefs.state.value.sharingEnabled) {
                            DirectVercelUploader.uploadLatest(
                                applicationContext,
                                explicitToggleKey = key,
                                force = true
                            )
                        }
                    },
                    onManualSync = {
                        DirectVercelUploader.uploadLatest(applicationContext, force = true)
                    }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        applyIntentConfigIfPresent(intent)
    }

    /**
     * Optional ADB shortcut so credentials can also be updated post-install without typing:
     * adb shell am start -n com.pulse.wear/.MainActivity --es api_url "https://..." --es sync_token "..."
     */
    private fun applyIntentConfigIfPresent(intent: Intent?) {
        val url = intent?.getStringExtra("api_url")
        val token = intent?.getStringExtra("sync_token")
        if (!url.isNullOrBlank() || !token.isNullOrBlank()) {
            WatchPrefs.setCredentials(applicationContext, url, token)
        }
    }
}

@Composable
private fun DirectWatchScreen(
    hasForegroundSensorPermission: () -> Boolean,
    hasBackgroundSensorPermission: () -> Boolean,
    onSetSharing: suspend (Boolean) -> Unit,
    onSelectMode: suspend (WatchSensorMode) -> Unit,
    onToggleMetric: suspend (String, Boolean) -> Unit,
    onManualSync: suspend () -> Unit
) {
    val state by WatchPrefs.state.collectAsState()
    val scope = rememberCoroutineScope()
    var pendingMode by remember { mutableStateOf<WatchSensorMode?>(null) }

    val backgroundPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        val mode = pendingMode
        pendingMode = null
        if (granted && mode != null) {
            scope.launch { onSelectMode(mode) }
        }
    }

    val foregroundPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val mode = pendingMode ?: return@rememberLauncherForActivityResult
        if (!hasForegroundSensorPermission()) {
            pendingMode = null
            return@rememberLauncherForActivityResult
        }
        // Android 13+ requires requesting BODY_SENSORS_BACKGROUND in a separate step after BODY_SENSORS.
        if (mode == WatchSensorMode.PASSIVE_BACKGROUND &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasBackgroundSensorPermission()
        ) {
            backgroundPermissionLauncher.launch(Manifest.permission.BODY_SENSORS_BACKGROUND)
        } else {
            pendingMode = null
            scope.launch { onSelectMode(mode) }
        }
    }

    fun requestModeWithPermissions(mode: WatchSensorMode) {
        if (!hasForegroundSensorPermission()) {
            pendingMode = mode
            val perms = buildList {
                add(Manifest.permission.BODY_SENSORS)
                add(Manifest.permission.ACTIVITY_RECOGNITION)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    add(Manifest.permission.POST_NOTIFICATIONS)
                }
            }.toTypedArray()
            foregroundPermissionLauncher.launch(perms)
            return
        }

        if (mode == WatchSensorMode.PASSIVE_BACKGROUND &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasBackgroundSensorPermission()
        ) {
            pendingMode = mode
            backgroundPermissionLauncher.launch(Manifest.permission.BODY_SENSORS_BACKGROUND)
            return
        }

        scope.launch { onSelectMode(mode) }
    }

    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 26.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        // Live BPM header
        item {
            Text(
                text = state.latestBpm?.let { "$it BPM" } ?: "— BPM",
                style = MaterialTheme.typography.title2,
                textAlign = TextAlign.Center
            )
        }

        // Direct HTTPS status
        item {
            Text(
                text = state.syncStatus,
                style = MaterialTheme.typography.caption2,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }

        // Global public sharing kill switch
        item {
            ToggleChip(
                checked = state.sharingEnabled,
                onCheckedChange = { next -> scope.launch { onSetSharing(next) } },
                label = { Text("Public Sharing") },
                toggleControl = { Switch(checked = state.sharingEnabled) },
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Mode: Active (~5s live target)
        item {
            Chip(
                onClick = { requestModeWithPermissions(WatchSensorMode.ACTIVE_FIVE_SECOND) },
                enabled = state.sharingEnabled,
                label = { Text("Active (~5s live)") },
                colors = if (state.mode == WatchSensorMode.ACTIVE_FIVE_SECOND) {
                    ChipDefaults.primaryChipColors()
                } else {
                    ChipDefaults.secondaryChipColors()
                },
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Mode: Background passive
        item {
            Chip(
                onClick = { requestModeWithPermissions(WatchSensorMode.PASSIVE_BACKGROUND) },
                enabled = state.sharingEnabled,
                label = { Text("Background (Batched)") },
                colors = if (state.mode == WatchSensorMode.PASSIVE_BACKGROUND) {
                    ChipDefaults.primaryChipColors()
                } else {
                    ChipDefaults.secondaryChipColors()
                },
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Mode: Sensors off
        item {
            Chip(
                onClick = { scope.launch { onSelectMode(WatchSensorMode.OFF) } },
                label = { Text("Sensors Off") },
                colors = ChipDefaults.secondaryChipColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Manual Sync Now button
        item {
            Chip(
                onClick = { scope.launch { onManualSync() } },
                label = { Text("Sync Now") },
                colors = ChipDefaults.secondaryChipColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Per-metric toggles directly on watch
        item {
            ToggleChip(
                checked = state.shareHeartRate,
                onCheckedChange = { next -> scope.launch { onToggleMetric("heartRate", next) } },
                label = { Text("Heart Rate") },
                toggleControl = { Switch(checked = state.shareHeartRate) },
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            ToggleChip(
                checked = state.shareWatchBattery,
                onCheckedChange = { next -> scope.launch { onToggleMetric("watchBattery", next) } },
                label = {
                    Text(state.latestBatteryPercent?.let { "Battery ($it%)" } ?: "Watch Battery")
                },
                toggleControl = { Switch(checked = state.shareWatchBattery) },
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            ToggleChip(
                checked = state.shareDailySteps,
                onCheckedChange = { next -> scope.launch { onToggleMetric("dailySteps", next) } },
                label = {
                    Text(state.latestSteps?.let { "Steps ($it)" } ?: "Daily Steps")
                },
                toggleControl = { Switch(checked = state.shareDailySteps) },
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            ToggleChip(
                checked = state.shareDailyCalories,
                onCheckedChange = { next -> scope.launch { onToggleMetric("dailyCalories", next) } },
                label = {
                    Text(state.latestCaloriesKcal?.let { "Calories ($it)" } ?: "Daily Calories")
                },
                toggleControl = { Switch(checked = state.shareDailyCalories) },
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}
