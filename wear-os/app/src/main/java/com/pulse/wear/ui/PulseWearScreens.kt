package com.pulse.wear.ui

import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.view.inputmethod.EditorInfo
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.CompactChip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.TimeText
import androidx.wear.compose.material.Vignette
import androidx.wear.compose.material.VignettePosition
import com.pulse.wear.data.SyncStatus
import com.pulse.wear.data.WatchTelemetryState
import com.pulse.wear.data.WearMonitoringMode
import kotlinx.coroutines.launch

private val PulseBg = Color(0xFF090B10)
private val PulseSurface = Color(0xFF151A26)
private val PulseRose = Color(0xFFF43F5E)
private val PulseEmerald = Color(0xFF10B981)
private val PulseAmber = Color(0xFFF59E0B)
private val PulseSlate = Color(0xFF94A3B8)

@Composable
fun PulseWearRoot(
    state: WatchTelemetryState,
    hasSensorPermission: Boolean,
    onRequestPermissions: () -> Unit,
    onPairSubmit: suspend (apiUrl: String, code: String) -> Result<Unit>,
    onSelectMode: (WearMonitoringMode) -> Unit,
    onSelectIntervalMs: (Long) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit
) {
    MaterialTheme {
        if (!state.isPaired) {
            PairingScreen(
                initialApiUrl = state.apiBaseUrl,
                statusNote = state.statusMessage,
                onPairSubmit = onPairSubmit
            )
        } else {
            LiveMonitorScreen(
                state = state,
                hasSensorPermission = hasSensorPermission,
                onRequestPermissions = onRequestPermissions,
                onSelectMode = onSelectMode,
                onSelectIntervalMs = onSelectIntervalMs,
                onSyncNow = onSyncNow,
                onUnpair = onUnpair
            )
        }
    }
}

@Composable
private fun PairingScreen(
    initialApiUrl: String,
    statusNote: String?,
    onPairSubmit: suspend (apiUrl: String, code: String) -> Result<Unit>
) {
    val listState = rememberScalingLazyListState()
    val scope = rememberCoroutineScope()

    var apiUrl by remember { mutableStateOf(initialApiUrl) }
    var pairingCode by remember { mutableStateOf("") }
    var errorMessage by remember { mutableStateOf<String?>(statusNote) }
    var busy by remember { mutableStateOf(false) }

    val urlInputLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val results = RemoteInput.getResultsFromIntent(result.data)
        val typed = results?.getCharSequence("input_url")?.toString()?.trim()
        if (!typed.isNullOrBlank()) {
            apiUrl = typed
        }
    }

    val codeInputLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val results = RemoteInput.getResultsFromIntent(result.data)
        val typed = results?.getCharSequence("input_code")?.toString()?.trim()
        if (!typed.isNullOrBlank()) {
            pairingCode = typed.uppercase()
        }
    }

    Scaffold(
        timeText = { TimeText() },
        vignette = { Vignette(vignettePosition = VignettePosition.TopAndBottom) },
        positionIndicator = { PositionIndicator(scalingLazyListState = listState) }
    ) {
        ScalingLazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(PulseBg),
            state = listState,
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            item {
                Text(
                    text = "Pair Pulse Watch",
                    color = Color.White,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(top = 16.dp)
                )
            }

            item {
                Text(
                    text = "Dashboard -> Add Device",
                    color = PulseSlate,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center
                )
            }

            item {
                Chip(
                    modifier = Modifier.fillMaxWidth(0.92f),
                    onClick = {
                        urlInputLauncher.launch(
                            buildRemoteTextInputIntent(
                                key = "input_url",
                                label = "Vercel HTTPS URL"
                            )
                        )
                    },
                    colors = ChipDefaults.secondaryChipColors(backgroundColor = PulseSurface),
                    label = { Text("Cloud URL", fontSize = 12.sp, color = Color.White) },
                    secondaryLabel = {
                        Text(
                            text = apiUrl.removePrefix("https://"),
                            fontSize = 10.sp,
                            color = PulseSlate,
                            maxLines = 1
                        )
                    }
                )
            }

            item {
                Chip(
                    modifier = Modifier.fillMaxWidth(0.92f),
                    onClick = {
                        codeInputLauncher.launch(
                            buildRemoteTextInputIntent(
                                key = "input_code",
                                label = "6-Char Pairing Code"
                            )
                        )
                    },
                    colors = ChipDefaults.secondaryChipColors(backgroundColor = PulseSurface),
                    label = {
                        Text(
                            text = if (pairingCode.isBlank()) "Enter Code" else pairingCode,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (pairingCode.isBlank()) Color.White else PulseEmerald
                        )
                    },
                    secondaryLabel = {
                        Text("Single-use 6-char code", fontSize = 10.sp, color = PulseSlate)
                    }
                )
            }

            if (!errorMessage.isNullOrBlank()) {
                item {
                    Text(
                        text = errorMessage!!,
                        color = PulseRose,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 12.dp)
                    )
                }
            }

            item {
                CompactChip(
                    onClick = {
                        if (busy) return@CompactChip
                        busy = true
                        errorMessage = null
                        scope.launch {
                            val res = onPairSubmit(apiUrl, pairingCode)
                            if (res.isFailure) {
                                errorMessage = res.exceptionOrNull()?.message ?: "Pairing failed"
                            }
                            busy = false
                        }
                    },
                    colors = ChipDefaults.primaryChipColors(backgroundColor = PulseRose),
                    label = {
                        Text(
                            text = if (busy) "Pairing…" else "Pair Watch",
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                )
            }
        }
    }
}

@Composable
private fun LiveMonitorScreen(
    state: WatchTelemetryState,
    hasSensorPermission: Boolean,
    onRequestPermissions: () -> Unit,
    onSelectMode: (WearMonitoringMode) -> Unit,
    onSelectIntervalMs: (Long) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit
) {
    val listState = rememberScalingLazyListState()

    val connectivityColor = when {
        state.syncStatus == SyncStatus.QUOTA_SUSPENDED -> PulseAmber
        state.isNetworkAvailable -> PulseEmerald
        else -> PulseAmber
    }

    val syncBadgeText = when (state.syncStatus) {
        SyncStatus.SYNCING -> "Syncing HTTPS…"
        SyncStatus.SYNCED -> "Online • Synced"
        SyncStatus.BUFFERING_OFFLINE -> "Offline • Buffered (${state.bufferedCount})"
        SyncStatus.QUOTA_SUSPENDED -> "Free-Tier Paused (${state.bufferedCount})"
        SyncStatus.REVOKED -> "Revoked"
        SyncStatus.ERROR -> "Retry Queued (${state.bufferedCount})"
        SyncStatus.IDLE -> if (state.isNetworkAvailable) "Online • Ready" else "Offline • Ready"
    }

    Scaffold(
        timeText = { TimeText() },
        vignette = { Vignette(vignettePosition = VignettePosition.TopAndBottom) },
        positionIndicator = { PositionIndicator(scalingLazyListState = listState) }
    ) {
        ScalingLazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(PulseBg),
            state = listState,
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            item {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.padding(top = 18.dp)
                ) {
                    Text(
                        text = syncBadgeText,
                        color = connectivityColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            text = state.currentBpm?.toString() ?: "--",
                            color = Color.White,
                            fontSize = 40.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = " BPM",
                            color = PulseRose,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(bottom = 7.dp)
                        )
                    }
                    Text(
                        text = "${state.monitoringMode.displayLabel} • ${state.uploadIntervalMs / 1000}s batch • Buf ${state.bufferedCount}",
                        color = PulseSlate,
                        fontSize = 10.sp
                    )
                }
            }

            if (!hasSensorPermission) {
                item {
                    Chip(
                        modifier = Modifier.fillMaxWidth(0.92f),
                        onClick = onRequestPermissions,
                        colors = ChipDefaults.primaryChipColors(backgroundColor = PulseRose),
                        label = {
                            Text("Grant Sensor Access", fontSize = 12.sp, color = Color.White)
                        }
                    )
                }
            }

            item {
                WearMonitoringMode.entries.forEach { mode ->
                    val selected = state.monitoringMode == mode
                    Chip(
                        modifier = Modifier
                            .fillMaxWidth(0.92f)
                            .padding(vertical = 2.dp),
                        onClick = { onSelectMode(mode) },
                        colors = ChipDefaults.chipColors(
                            backgroundColor = if (selected) PulseRose else PulseSurface
                        ),
                        label = {
                            Text(
                                text = mode.displayLabel,
                                fontSize = 12.sp,
                                color = Color.White,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal
                            )
                        }
                    )
                }
            }

            item {
                val nextInterval = when (state.uploadIntervalMs) {
                    5_000L -> 10_000L
                    10_000L -> 15_000L
                    15_000L -> 30_000L
                    else -> 5_000L
                }
                Chip(
                    modifier = Modifier.fillMaxWidth(0.92f),
                    onClick = { onSelectIntervalMs(nextInterval) },
                    colors = ChipDefaults.secondaryChipColors(backgroundColor = PulseSurface),
                    label = {
                        Text(
                            text = "Upload Interval: ${state.uploadIntervalMs / 1000}s",
                            fontSize = 11.sp,
                            color = Color.White
                        )
                    },
                    secondaryLabel = {
                        Text("Tap to cycle (5s / 10s / 15s / 30s)", fontSize = 9.sp, color = PulseSlate)
                    }
                )
            }

            item {
                CompactChip(
                    onClick = onSyncNow,
                    colors = ChipDefaults.secondaryChipColors(backgroundColor = PulseSurface),
                    label = {
                        Text("Sync Buffered Now", fontSize = 11.sp, color = PulseEmerald)
                    }
                )
            }

            item {
                CompactChip(
                    onClick = onUnpair,
                    colors = ChipDefaults.secondaryChipColors(backgroundColor = PulseSurface),
                    label = {
                        Text("Unpair Watch", fontSize = 11.sp, color = PulseSlate)
                    }
                )
            }
        }
    }
}

private fun buildRemoteTextInputIntent(key: String, label: String): Intent {
    val remoteInput = RemoteInput.Builder(key)
        .setLabel(label)
        .build()

    return Intent("android.support.wearable.input.action.REMOTE_INPUT").apply {
        putExtra("android.support.wearable.input.extra.REMOTE_INPUTS", arrayOf(remoteInput))
        putExtra("android.support.wearable.input.extra.TITLE", label)
        putExtra(
            "android.support.wearable.input.extra.INPUT_ACTION_TYPE",
            EditorInfo.IME_ACTION_DONE
        )
    }
}
