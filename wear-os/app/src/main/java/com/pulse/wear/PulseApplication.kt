package com.pulse.wear

import android.app.Application
import com.pulse.wear.data.CredentialStore
import com.pulse.wear.data.LocalMeasurementBuffer
import com.pulse.wear.health.HealthServicesController
import com.pulse.wear.network.CloudSyncEngine

class PulseApplication : Application() {

    lateinit var credentialStore: CredentialStore
        private set

    lateinit var measurementBuffer: LocalMeasurementBuffer
        private set

    lateinit var syncEngine: CloudSyncEngine
        private set

    lateinit var healthController: HealthServicesController
        private set

    override fun onCreate() {
        super.onCreate()
        credentialStore = CredentialStore(this)
        measurementBuffer = LocalMeasurementBuffer(this)
        syncEngine = CloudSyncEngine(this, credentialStore, measurementBuffer)
        healthController = HealthServicesController(this, syncEngine)
    }
}
