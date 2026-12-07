package com.pulse.companion

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.pulse.companion.data.CompanionPrefs
import com.pulse.companion.data.MetricSharingConfig
import com.pulse.companion.health.HealthConnectManager
import com.pulse.companion.health.HealthReadSnapshot
import com.pulse.companion.network.HealthApiUploader
import com.pulse.companion.sync.ActiveSyncService
import com.pulse.companion.sync.HealthSyncWorker
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val prefs = CompanionPrefs(applicationContext)
        val healthManager = HealthConnectManager(applicationContext)
        val uploader = HealthApiUploader(applicationContext)

        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    CompanionAppScreen(
                        prefs = prefs,
                        healthManager = healthManager,
                        uploader = uploader,
                        onOpenHealthConnectStore = {
                            val marketIntent = Intent(
                                Intent.ACTION_VIEW,
                                Uri.parse("market://details?id=com.google.android.apps.healthdata")
                            )
                            runCatching { startActivity(marketIntent) }
                        },
                        onToggleActiveService = { enabled ->
                            ActiveSyncService.setRunning(applicationContext, enabled)
                        },
                        onUpdateWorkerSchedule = { sharingEnabled ->
                            HealthSyncWorker.updateSchedule(applicationContext, sharingEnabled)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun CompanionAppScreen(
    prefs: CompanionPrefs,
    healthManager: HealthConnectManager,
    uploader: HealthApiUploader,
    onOpenHealthConnectStore: () -> Unit,
    onToggleActiveService: (Boolean) -> Unit,
    onUpdateWorkerSchedule: (Boolean) -> Unit
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var apiUrl by remember { mutableStateOf(prefs.apiBaseUrl) }
    var authToken by remember { mutableStateOf(prefs.syncAuthToken) }
    var sharingEnabled by remember { mutableStateOf(prefs.sharingEnabled) }
    var activeSyncEnabled by remember { mutableStateOf(prefs.activeSyncEnabled) }
    var metricFlags by remember { mutableStateOf(prefs.getMetricSharingConfig()) }
    var serverStatus by remember { mutableStateOf(prefs.serverStatusText) }
    var lastSyncMs by remember { mutableLongStateOf(prefs.lastSuccessfulSyncEpochMs) }
    var healthSnapshot by remember { mutableStateOf<HealthReadSnapshot?>(null) }
    var isSyncing by remember { mutableStateOf(false) }

    suspend fun refreshLocalHealth() {
        healthSnapshot = healthManager.readVerifiedMetrics(prefs.getCachedWearHeartRate())
    }

    suspend fun triggerSync() {
        isSyncing = true
        val result = uploader.syncNow(force = true)
        if (result.snapshot != null) {
            healthSnapshot = result.snapshot
        } else {
            refreshLocalHealth()
        }
        serverStatus = prefs.serverStatusText
        lastSyncMs = prefs.lastSuccessfulSyncEpochMs
        isSyncing = false
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = PermissionController.createRequestPermissionResultContract()
    ) {
        scope.launch { refreshLocalHealth() }
    }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        refreshLocalHealth()
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                activeSyncEnabled = prefs.activeSyncEnabled
                serverStatus = prefs.serverStatusText
                lastSyncMs = prefs.lastSuccessfulSyncEpochMs
                scope.launch { refreshLocalHealth() }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val sdkStatus = healthSnapshot?.sdkStatus ?: healthManager.getSdkStatus()
    val grantedCount = healthSnapshot?.grantedPermissionCount ?: 0
    val totalCount = healthSnapshot?.totalPermissionCount ?: HealthConnectManager.REQUIRED_PERMISSIONS.size

    Column(
        modifier = Modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "Pulse Companion",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold
        )

        // 1, 2, 3: Health Connect permission status, Server connection status, Last successful sync
        OutlinedCard(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                val hcStatusLabel = when (sdkStatus) {
                    HealthConnectClient.SDK_AVAILABLE ->
                        "Granted $grantedCount / $totalCount permissions"
                    HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                        "Health Connect update required"
                    else -> "Health Connect unavailable"
                }

                StatusRow("Health Connect", hcStatusLabel)
                StatusRow("Server Status", serverStatus)
                StatusRow(
                    "Last Sync",
                    if (lastSyncMs > 0L) {
                        DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM)
                            .format(Date(lastSyncMs))
                    } else {
                        "Never"
                    }
                )

                Spacer(modifier = Modifier.height(4.dp))

                if (sdkStatus == HealthConnectClient.SDK_AVAILABLE) {
                    OutlinedButton(
                        onClick = {
                            permissionLauncher.launch(healthManager.getRequestablePermissions())
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            if (grantedCount == totalCount) {
                                "Review Health Connect Permissions"
                            } else {
                                "Grant Health Connect Permissions"
                            }
                        )
                    }
                } else {
                    OutlinedButton(
                        onClick = onOpenHealthConnectStore,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Install / Update Health Connect")
                    }
                }
            }
        }

        // 4 & 6: Public sharing kill switch, Manual sync button, Optional active 5s sync mode
        OutlinedCard(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Public Sharing", fontWeight = FontWeight.Medium)
                        Text(
                            "Turning off removes public data immediately",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Switch(
                        checked = sharingEnabled,
                        onCheckedChange = { enabled ->
                            sharingEnabled = enabled
                            prefs.sharingEnabled = enabled
                            onUpdateWorkerSchedule(enabled)
                            if (!enabled && activeSyncEnabled) {
                                activeSyncEnabled = false
                                prefs.activeSyncEnabled = false
                                onToggleActiveService(false)
                            }
                            // Immediately synchronize so kill switch takes effect right away
                            scope.launch { triggerSync() }
                        }
                    )
                }

                HorizontalDivider()

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Active 5s Sync Mode (Optional)", fontWeight = FontWeight.Medium)
                        Text(
                            "User-initiated foreground sync while active",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Switch(
                        checked = activeSyncEnabled,
                        enabled = sharingEnabled,
                        onCheckedChange = { enabled ->
                            if (enabled &&
                                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                                ContextCompat.checkSelfPermission(
                                    context,
                                    Manifest.permission.POST_NOTIFICATIONS
                                ) != PackageManager.PERMISSION_GRANTED
                            ) {
                                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                            activeSyncEnabled = enabled
                            prefs.activeSyncEnabled = enabled
                            onToggleActiveService(enabled)
                        }
                    )
                }

                Button(
                    onClick = { scope.launch { triggerSync() } },
                    enabled = !isSyncing,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (isSyncing) "Syncing…" else "Sync Now")
                }
            }
        }

        // 5: Individual metric sharing toggles + verified Health Connect availability
        OutlinedCard(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text("Approved Public Metrics", fontWeight = FontWeight.Medium)

                val metricRows = listOf(
                    Triple("heartRate", "Heart Rate (BPM)", metricFlags.heartRate),
                    Triple("restingHeartRate", "Resting Heart Rate", metricFlags.restingHeartRate),
                    Triple("dailySteps", "Daily Steps", metricFlags.dailySteps),
                    Triple("dailyCalories", "Daily Calories Burned", metricFlags.dailyCalories),
                    Triple("sleepDuration", "Previous Night's Sleep", metricFlags.sleepDuration),
                    Triple("hrv", "Heart Rate Variability", metricFlags.hrv),
                    Triple("spo2", "Blood Oxygen (SpO2)", metricFlags.spo2)
                )

                metricRows.forEachIndexed { idx, (key, label, isChecked) ->
                    val report = healthSnapshot?.reports?.get(key)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(label, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                text = report?.statusSummary ?: "Checking Health Connect…",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = isChecked,
                            onCheckedChange = { next ->
                                prefs.setMetricEnabled(key, next)
                                metricFlags = prefs.getMetricSharingConfig()
                                if (sharingEnabled) {
                                    scope.launch { triggerSync() }
                                }
                            }
                        )
                    }
                    if (idx < metricRows.lastIndex) {
                        HorizontalDivider()
                    }
                }
            }
        }

        // 7: API endpoint and authentication settings
        OutlinedCard(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("API Endpoint & Authentication", fontWeight = FontWeight.Medium)

                OutlinedTextField(
                    value = apiUrl,
                    onValueChange = {
                        apiUrl = it
                        prefs.apiBaseUrl = it
                    },
                    label = { Text("Vercel Website URL") },
                    placeholder = { Text("https://your-site.vercel.app") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = authToken,
                    onValueChange = {
                        authToken = it
                        prefs.syncAuthToken = it
                    },
                    label = { Text("PULSE_SYNC_SECRET Token") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

@Composable
private fun StatusRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
    }
}
