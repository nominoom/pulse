package com.pulse.wear

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.pulse.wear.data.WearMonitoringMode
import com.pulse.wear.ui.PulseWearRoot

class MainActivity : ComponentActivity() {

    private var hasSensorPermission by mutableStateOf(false)

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        hasSensorPermission = checkBodySensorPermission()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val app = application as PulseApplication
        hasSensorPermission = checkBodySensorPermission()

        if (!hasSensorPermission) {
            requestRequiredPermissions()
        }

        setContent {
            val telemetryState by app.syncEngine.state.collectAsState()

            PulseWearRoot(
                state = telemetryState,
                hasSensorPermission = hasSensorPermission,
                onRequestPermissions = { requestRequiredPermissions() },
                onPairSubmit = { apiUrl, code ->
                    app.syncEngine.claimPairingCode(apiUrl, code)
                },
                onSelectMode = { mode ->
                    if (!checkBodySensorPermission() && mode != WearMonitoringMode.PAUSED) {
                        requestRequiredPermissions()
                    } else {
                        app.healthController.setMode(mode)
                    }
                },
                onSelectIntervalMs = { intervalMs ->
                    app.syncEngine.setCustomUploadInterval(intervalMs)
                },
                onSyncNow = {
                    app.syncEngine.triggerImmediateSync()
                },
                onUnpair = {
                    app.healthController.setMode(WearMonitoringMode.PAUSED)
                    app.syncEngine.unpairDevice()
                }
            )
        }
    }

    private fun checkBodySensorPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.BODY_SENSORS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun requestRequiredPermissions() {
        val permissions = mutableListOf(Manifest.permission.BODY_SENSORS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permissions.add(Manifest.permission.BODY_SENSORS_BACKGROUND)
            permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        permissionLauncher.launch(permissions.toTypedArray())
    }
}
