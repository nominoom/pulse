package com.pulse.companion.wear.datalayer

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import com.pulse.companion.wear.health.ActiveHeartRateService

/**
 * Receives `start_active` / `stop_active` triggers from the paired Pixel phone
 * when the user toggles Active 5s Sync Mode in the phone companion app.
 */
class PhoneControlListenerService : WearableListenerService() {

    override fun onMessageReceived(messageEvent: MessageEvent) {
        if (messageEvent.path != "/pulse/control") {
            super.onMessageReceived(messageEvent)
            return
        }

        when (messageEvent.data.decodeToString()) {
            "start_active" -> ActiveHeartRateService.start(applicationContext)
            "stop_active" -> ActiveHeartRateService.stop(applicationContext)
        }
    }
}
