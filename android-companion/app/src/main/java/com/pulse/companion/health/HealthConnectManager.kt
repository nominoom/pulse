package com.pulse.companion.health

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.feature.ExperimentalFeatureAvailabilityApi
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.pulse.companion.data.CachedWearHeartRate
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt

data class VerifiedMetricSample(
    val numericValue: Double,
    val isInteger: Boolean,
    val measuredAt: Instant,
    val sourceLabel: String,
    val wireSource: String? = null
)

data class MetricAvailabilityReport(
    val metricKey: String,
    val title: String,
    val permissionGranted: Boolean,
    val exposedByHealthApp: Boolean,
    val statusSummary: String,
    val sample: VerifiedMetricSample?
)

data class HealthReadSnapshot(
    val sdkStatus: Int,
    val grantedPermissionCount: Int,
    val totalPermissionCount: Int,
    val reports: Map<String, MetricAvailabilityReport>
)

/**
 * Reads and verifies each of the 7 Pixel Watch metrics from Android Health Connect.
 * Never fabricates or zero-fills unavailable metrics: a metric is reported ONLY when
 * an installed health app (e.g. Fitbit) has actually written records to Health Connect
 * (or the optional Wear OS Data Layer companion delivered a newer live heart-rate sample).
 */
class HealthConnectManager(private val context: Context) {

    companion object {
        val REQUIRED_PERMISSIONS: Set<String> = setOf(
            HealthPermission.getReadPermission(HeartRateRecord::class),
            HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
            HealthPermission.getReadPermission(OxygenSaturationRecord::class)
        )
    }

    fun getSdkStatus(): Int = HealthConnectClient.getSdkStatus(context)

    @OptIn(ExperimentalFeatureAvailabilityApi::class)
    fun getRequestablePermissions(): Set<String> {
        val client = getClientOrNull() ?: return REQUIRED_PERMISSIONS
        val supportsBackground = runCatching {
            client.features.getFeatureStatus(
                HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND
            ) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
        }.getOrDefault(false)
        return if (supportsBackground) {
            REQUIRED_PERMISSIONS + HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
        } else {
            REQUIRED_PERMISSIONS
        }
    }

    private fun getClientOrNull(): HealthConnectClient? {
        return if (getSdkStatus() == HealthConnectClient.SDK_AVAILABLE) {
            HealthConnectClient.getOrCreate(context)
        } else {
            null
        }
    }

    suspend fun getGrantedPermissions(): Set<String> {
        val client = getClientOrNull() ?: return emptySet()
        return runCatching {
            client.permissionController.getGrantedPermissions().intersect(REQUIRED_PERMISSIONS)
        }.getOrDefault(emptySet())
    }

    suspend fun readVerifiedMetrics(cachedWearHr: CachedWearHeartRate?): HealthReadSnapshot {
        val sdkStatus = getSdkStatus()
        val client = getClientOrNull()
        if (client == null) {
            return HealthReadSnapshot(
                sdkStatus = sdkStatus,
                grantedPermissionCount = 0,
                totalPermissionCount = REQUIRED_PERMISSIONS.size,
                reports = emptyMap()
            )
        }

        val granted = getGrantedPermissions()
        val now = Instant.now()
        val zone = ZoneId.systemDefault()
        val startOfToday = LocalDate.now(zone).atStartOfDay(zone).toInstant()

        val reports = linkedMapOf<String, MetricAvailabilityReport>()

        // 1. Heart Rate (Health Connect + optional fresher Wear OS Data Layer live sample)
        val hrPerm = HealthPermission.getReadPermission(HeartRateRecord::class)
        reports["heartRate"] = readHeartRate(
            client = client,
            hasPermission = granted.contains(hrPerm),
            now = now,
            cachedWearHr = cachedWearHr
        )

        // 2. Resting Heart Rate
        val rhrPerm = HealthPermission.getReadPermission(RestingHeartRateRecord::class)
        reports["restingHeartRate"] = readRestingHeartRate(
            client = client,
            hasPermission = granted.contains(rhrPerm),
            now = now
        )

        // 3. Daily Steps (verified record existence + deduplicated aggregate)
        val stepsPerm = HealthPermission.getReadPermission(StepsRecord::class)
        reports["dailySteps"] = readDailySteps(
            client = client,
            hasPermission = granted.contains(stepsPerm),
            startOfToday = startOfToday,
            now = now
        )

        // 4. Daily Calories Burned (verified record existence + deduplicated aggregate)
        val calPerm = HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class)
        reports["dailyCalories"] = readDailyCalories(
            client = client,
            hasPermission = granted.contains(calPerm),
            startOfToday = startOfToday,
            now = now
        )

        // 5. Previous Night's Sleep Duration
        val sleepPerm = HealthPermission.getReadPermission(SleepSessionRecord::class)
        reports["sleepDuration"] = readSleepDuration(
            client = client,
            hasPermission = granted.contains(sleepPerm),
            now = now
        )

        // 6. Heart Rate Variability (RMSSD)
        val hrvPerm = HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class)
        reports["hrv"] = readHrv(
            client = client,
            hasPermission = granted.contains(hrvPerm),
            now = now
        )

        // 7. Blood Oxygen Saturation (SpO2)
        val spo2Perm = HealthPermission.getReadPermission(OxygenSaturationRecord::class)
        reports["spo2"] = readSpo2(
            client = client,
            hasPermission = granted.contains(spo2Perm),
            now = now
        )

        return HealthReadSnapshot(
            sdkStatus = sdkStatus,
            grantedPermissionCount = granted.size,
            totalPermissionCount = REQUIRED_PERMISSIONS.size,
            reports = reports
        )
    }

    private suspend fun readHeartRate(
        client: HealthConnectClient,
        hasPermission: Boolean,
        now: Instant,
        cachedWearHr: CachedWearHeartRate?
    ): MetricAvailabilityReport {
        var hcSample: VerifiedMetricSample? = null

        if (hasPermission) {
            runCatching {
                val response = client.readRecords(
                    ReadRecordsRequest(
                        recordType = HeartRateRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(now.minus(Duration.ofHours(24)), now),
                        ascendingOrder = false,
                        pageSize = 10
                    )
                )
                var latestTime: Instant? = null
                var latestBpm: Long? = null
                var latestOrigin = ""

                for (record in response.records) {
                    for (sample in record.samples) {
                        if (latestTime == null || sample.time.isAfter(latestTime)) {
                            latestTime = sample.time
                            latestBpm = sample.beatsPerMinute
                            latestOrigin = formatOrigin(record.metadata.dataOrigin.packageName)
                        }
                    }
                }

                if (latestBpm != null && latestTime != null && latestBpm in 25..250) {
                    hcSample = VerifiedMetricSample(
                        numericValue = latestBpm.toDouble(),
                        isInteger = true,
                        measuredAt = latestTime,
                        sourceLabel = latestOrigin,
                        wireSource = "health_connect"
                    )
                }
            }
        }

        val wearSample = cachedWearHr?.let {
            val wearInstant = Instant.ofEpochMilli(it.measuredAtEpochMs)
            if (!wearInstant.isAfter(now.plusSeconds(120))) {
                VerifiedMetricSample(
                    numericValue = it.bpm.toDouble(),
                    isInteger = true,
                    measuredAt = wearInstant,
                    sourceLabel = "Wear Data Layer",
                    wireSource = "wear_data_layer"
                )
            } else null
        }

        // Choose whichever actual sensor reading is fresher
        val chosen = when {
            wearSample != null && hcSample != null ->
                if (wearSample.measuredAt.isAfter(hcSample!!.measuredAt)) wearSample else hcSample
            wearSample != null -> wearSample
            else -> hcSample
        }

        val summary = when {
            chosen != null -> "${chosen.numericValue.roundToInt()} bpm · ${chosen.sourceLabel}"
            !hasPermission -> "Permission not granted"
            else -> "No recent HeartRateRecord in Health Connect"
        }

        return MetricAvailabilityReport(
            metricKey = "heartRate",
            title = "Heart Rate",
            permissionGranted = hasPermission || wearSample != null,
            exposedByHealthApp = chosen != null,
            statusSummary = summary,
            sample = chosen
        )
    }

    private suspend fun readRestingHeartRate(
        client: HealthConnectClient,
        hasPermission: Boolean,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("restingHeartRate", "Resting Heart Rate")
        }
        val sample = runCatching {
            val res = client.readRecords(
                ReadRecordsRequest(
                    recordType = RestingHeartRateRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(Duration.ofHours(48)), now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            )
            val latest = res.records.maxByOrNull { it.time }
            if (latest != null && latest.beatsPerMinute in 25..220) {
                VerifiedMetricSample(
                    numericValue = latest.beatsPerMinute.toDouble(),
                    isInteger = true,
                    measuredAt = latest.time,
                    sourceLabel = formatOrigin(latest.metadata.dataOrigin.packageName)
                )
            } else null
        }.getOrNull()

        return MetricAvailabilityReport(
            metricKey = "restingHeartRate",
            title = "Resting Heart Rate",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = sample?.let { "${it.numericValue.roundToInt()} bpm · ${it.sourceLabel}" }
                ?: "Not exposed in Health Connect (last 48h)",
            sample = sample
        )
    }

    private suspend fun readDailySteps(
        client: HealthConnectClient,
        hasPermission: Boolean,
        startOfToday: Instant,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("dailySteps", "Daily Steps")
        }
        val sample = runCatching {
            val records = client.readRecords(
                ReadRecordsRequest(
                    recordType = StepsRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(startOfToday, now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            ).records
            if (records.isEmpty()) return@runCatching null

            val latestEnd = records.maxOf { it.endTime }
            val origin = formatOrigin(records.first().metadata.dataOrigin.packageName)
            val agg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(StepsRecord.COUNT_TOTAL),
                    timeRangeFilter = TimeRangeFilter.between(startOfToday, now)
                )
            )
            val total = agg[StepsRecord.COUNT_TOTAL] ?: return@runCatching null
            VerifiedMetricSample(
                numericValue = total.toDouble(),
                isInteger = true,
                measuredAt = latestEnd,
                sourceLabel = origin
            )
        }.getOrNull()

        return MetricAvailabilityReport(
            metricKey = "dailySteps",
            title = "Daily Steps",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = sample?.let { "${it.numericValue.roundToInt()} steps · ${it.sourceLabel}" }
                ?: "No step records written today",
            sample = sample
        )
    }

    private suspend fun readDailyCalories(
        client: HealthConnectClient,
        hasPermission: Boolean,
        startOfToday: Instant,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("dailyCalories", "Daily Calories Burned")
        }
        val sample = runCatching {
            val records = client.readRecords(
                ReadRecordsRequest(
                    recordType = TotalCaloriesBurnedRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(startOfToday, now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            ).records
            if (records.isEmpty()) return@runCatching null

            val latestEnd = records.maxOf { it.endTime }
            val origin = formatOrigin(records.first().metadata.dataOrigin.packageName)
            val agg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(TotalCaloriesBurnedRecord.ENERGY_TOTAL),
                    timeRangeFilter = TimeRangeFilter.between(startOfToday, now)
                )
            )
            val energy = agg[TotalCaloriesBurnedRecord.ENERGY_TOTAL] ?: return@runCatching null
            val kcal = energy.inKilocalories.roundToInt()
            if (kcal !in 0..30000) return@runCatching null
            VerifiedMetricSample(
                numericValue = kcal.toDouble(),
                isInteger = true,
                measuredAt = latestEnd,
                sourceLabel = origin
            )
        }.getOrNull()

        return MetricAvailabilityReport(
            metricKey = "dailyCalories",
            title = "Daily Calories Burned",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = sample?.let { "${it.numericValue.roundToInt()} kcal · ${it.sourceLabel}" }
                ?: "No calorie records written today",
            sample = sample
        )
    }

    private suspend fun readSleepDuration(
        client: HealthConnectClient,
        hasPermission: Boolean,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("sleepDuration", "Previous Night's Sleep")
        }
        val sample = runCatching {
            val sessions = client.readRecords(
                ReadRecordsRequest(
                    recordType = SleepSessionRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(Duration.ofHours(36)), now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            ).records
            val latest = sessions.maxByOrNull { it.endTime } ?: return@runCatching null
            val minutes = Duration.between(latest.startTime, latest.endTime).toMinutes()
            if (minutes !in 1..1440) return@runCatching null
            VerifiedMetricSample(
                numericValue = minutes.toDouble(),
                isInteger = true,
                measuredAt = latest.endTime,
                sourceLabel = formatOrigin(latest.metadata.dataOrigin.packageName)
            )
        }.getOrNull()

        val summary = sample?.let {
            val mins = it.numericValue.roundToInt()
            "${mins / 60}h ${mins % 60}m · ${it.sourceLabel}"
        } ?: "No sleep session in last 36h"

        return MetricAvailabilityReport(
            metricKey = "sleepDuration",
            title = "Previous Night's Sleep",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = summary,
            sample = sample
        )
    }

    private suspend fun readHrv(
        client: HealthConnectClient,
        hasPermission: Boolean,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("hrv", "Heart Rate Variability")
        }
        val sample = runCatching {
            val records = client.readRecords(
                ReadRecordsRequest(
                    recordType = HeartRateVariabilityRmssdRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(Duration.ofHours(48)), now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            ).records
            val latest = records.maxByOrNull { it.time } ?: return@runCatching null
            val ms = (latest.heartRateVariabilityMillis * 10.0).roundToInt() / 10.0
            if (ms < 1.0 || ms > 400.0) return@runCatching null
            VerifiedMetricSample(
                numericValue = ms,
                isInteger = false,
                measuredAt = latest.time,
                sourceLabel = formatOrigin(latest.metadata.dataOrigin.packageName)
            )
        }.getOrNull()

        return MetricAvailabilityReport(
            metricKey = "hrv",
            title = "Heart Rate Variability",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = sample?.let { "${it.numericValue} ms · ${it.sourceLabel}" }
                ?: "Not exposed in Health Connect (last 48h)",
            sample = sample
        )
    }

    private suspend fun readSpo2(
        client: HealthConnectClient,
        hasPermission: Boolean,
        now: Instant
    ): MetricAvailabilityReport {
        if (!hasPermission) {
            return ungrantedReport("spo2", "Blood Oxygen (SpO2)")
        }
        val sample = runCatching {
            val records = client.readRecords(
                ReadRecordsRequest(
                    recordType = OxygenSaturationRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(now.minus(Duration.ofHours(48)), now),
                    ascendingOrder = false,
                    pageSize = 5
                )
            ).records
            val latest = records.maxByOrNull { it.time } ?: return@runCatching null
            val pct = (latest.percentage.value * 10.0).roundToInt() / 10.0
            if (pct < 50.0 || pct > 100.0) return@runCatching null
            VerifiedMetricSample(
                numericValue = pct,
                isInteger = false,
                measuredAt = latest.time,
                sourceLabel = formatOrigin(latest.metadata.dataOrigin.packageName)
            )
        }.getOrNull()

        return MetricAvailabilityReport(
            metricKey = "spo2",
            title = "Blood Oxygen (SpO2)",
            permissionGranted = true,
            exposedByHealthApp = sample != null,
            statusSummary = sample?.let { "${it.numericValue}% · ${it.sourceLabel}" }
                ?: "Not exposed in Health Connect (last 48h)",
            sample = sample
        )
    }

    private fun ungrantedReport(key: String, title: String) = MetricAvailabilityReport(
        metricKey = key,
        title = title,
        permissionGranted = false,
        exposedByHealthApp = false,
        statusSummary = "Permission not granted",
        sample = null
    )

    private fun formatOrigin(packageName: String): String = when {
        packageName.contains("fitbit", ignoreCase = true) -> "Fitbit"
        packageName.contains("fitness", ignoreCase = true) -> "Google Fit"
        packageName.contains("health", ignoreCase = true) -> "Health Services"
        packageName.isBlank() -> "Health Connect"
        else -> packageName.substringAfterLast('.')
    }
}
