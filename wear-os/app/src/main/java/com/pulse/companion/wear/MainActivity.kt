package com.pulse.companion.wear

import android.Manifest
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.pulse.companion.wear.datalayer.PhoneRelayClient
import com.pulse.companion.wear.datalayer.WatchMonitorMode
import com.pulse.companion.wear.health.ActiveHeartRateService
import com.pulse.companion.wear.health.PassiveHeartRateService
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            MaterialTheme {
                WearRelayScreen(
                    hasSensorPermission = {
                        ContextCompat.checkSelfPermission(
                            this,
                            Manifest.permission.BODY_SENSORS
                        ) == PackageManager.PERMISSION_GRANTED
                    },
                    onCheckPhone = {
                        PhoneRelayClient.refreshPhoneConnection(applicationContext)
                    },
                    onSelectMode = { mode ->
                        when (mode) {
                            WatchMonitorMode.ACTIVE_FIVE_SECOND -> {
                                PassiveHeartRateService.setEnabled(applicationContext, false)
                                ActiveHeartRateService.start(applicationContext)
                            }
                            WatchMonitorMode.PASSIVE_BACKGROUND -> {
                                ActiveHeartRateService.stop(applicationContext)
                                PassiveHeartRateService.setEnabled(applicationContext, true)
                            }
                            WatchMonitorMode.OFF -> {
                                ActiveHeartRateService.stop(applicationContext)
                                PassiveHeartRateService.setEnabled(applicationContext, false)
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun WearRelayScreen(
    hasSensorPermission: () -> Boolean,
    onCheckPhone: suspend () -> Boolean,
    onSelectMode: suspend (WatchMonitorMode) -> Unit
) {
    val uiState by PhoneRelayClient.state.collectAsState()
    val scope = rememberCoroutineScope()

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { }

    fun ensurePermissionsIfNeeded(): Boolean {
        if (hasSensorPermission()) return true
        val perms = buildList {
            add(Manifest.permission.BODY_SENSORS)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(Manifest.permission.BODY_SENSORS_BACKGROUND)
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }.toTypedArray()
        permissionLauncher.launch(perms)
        return false
    }

    LaunchedEffect(Unit) {
        onCheckPhone()
    }

    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        item {
            Text(
                text = uiState.latestBpm?.let { "$it BPM" } ?: "— BPM",
                style = MaterialTheme.typography.title2,
                textAlign = TextAlign.Center
            )
        }

        item {
            Text(
                text = if (uiState.phoneConnected) "Pixel phone linked" else "Check phone link",
                style = MaterialTheme.typography.caption2,
                textAlign = TextAlign.Center
            )
        }

        item {
            Chip(
                onClick = {
                    if (ensurePermissionsIfNeeded()) {
                        scope.launch { onSelectMode(WatchMonitorMode.ACTIVE_FIVE_SECOND) }
                    }
                },
                label = { Text("Active (~5s target)") },
                colors = if (uiState.mode == WatchMonitorMode.ACTIVE_FIVE_SECOND) {
                    ChipDefaults.primaryChipColors()
                } else {
                    ChipDefaults.secondaryChipColors()
                },
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Chip(
                onClick = {
                    if (ensurePermissionsIfNeeded()) {
                        scope.launch { onSelectMode(WatchMonitorMode.PASSIVE_BACKGROUND) }
                    }
                },
                label = { Text("Background (Batched)") },
                colors = if (uiState.mode == WatchMonitorMode.PASSIVE_BACKGROUND) {
                    ChipDefaults.primaryChipColors()
                } else {
                    ChipDefaults.secondaryChipColors()
                },
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Chip(
                onClick = { scope.launch { onSelectMode(WatchMonitorMode.OFF) } },
                label = { Text("Off") },
                colors = ChipDefaults.secondaryChipColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}
