package com.pulse.wear.health

import androidx.health.services.client.PassiveListenerService
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.HeartRateAccuracy
import com.pulse.wear.PulseApplication
import com.pulse.wear.data.WearMonitoringMode

/**
 * Low-power background PassiveListenerService receiving batched heart rate updates
 * from Wear OS Health Services when passive monitoring mode is enabled.
 */
class PassiveHeartRateService : PassiveListenerService() {

    override fun onNewDataPointsReceived(dataPoints: DataPointContainer) {
        val app = application as PulseApplication
        val hrPoints = dataPoints.getData(DataType.HEART_RATE_BPM)

        var receivedAny = false
        for (point in hrPoints) {
            val bpm = point.value.toInt()
            if (bpm in 20..260) {
                val accuracy = ActiveHeartRateService.mapAccuracy(
                    point.accuracy as? HeartRateAccuracy
                )
                app.syncEngine.onNewSensorMeasurement(
                    bpm = bpm,
                    accuracy = accuracy,
                    mode = WearMonitoringMode.PASSIVE
                )
                receivedAny = true
            }
        }

        if (receivedAny) {
            app.syncEngine.triggerImmediateSync()
        }
    }
}
