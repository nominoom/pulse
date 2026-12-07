# Pulse — Baymax Integration & Authenticated OBS Overlay

## 1. Future Baymax Companion Integration

Pulse provides a dedicated, free-tier-friendly read-only telemetry summary endpoint designed for future integration with a **Baymax** personal health/companion assistant without querying raw measurement tables directly.

### Enabling Baymax Access

1. Sign in to the Pulse Dashboard.
2. Under **Free-Tier Guardrails, Intervals & Integrations → Baymax Companion API**, click **Enable Baymax Access**.
3. Copy the one-time bearer token (`pls_bmx_...`). Only its HMAC-SHA-256 hash is stored in `user_preferences.baymax_token_hash`.
4. You can rotate or revoke access at any time with a single click.

### Endpoint Contract

- **Request:**
  ```http
  GET /api/integrations/baymax/summary HTTP/1.1
  Host: your-pulse-app.vercel.app
  Authorization: Bearer pls_bmx_<48-hex-chars>
  ```
- **Response (`pulse.baymax.v1`):**
  ```json
  {
    "schemaVersion": "pulse.baymax.v1",
    "generatedAt": "2026-12-07T07:30:00.000Z",
    "status": "online",
    "currentReading": {
      "bpm": 74,
      "zone": "Resting",
      "accuracy": "high",
      "monitoringMode": "active",
      "recordedAt": "2026-12-07T07:29:58.000Z",
      "ageSeconds": 2
    },
    "recentWindow15m": {
      "sampleCount": 180,
      "minBpm": 66,
      "maxBpm": 88,
      "avgBpm": 73.4,
      "trendDeltaBpm": 1.8
    },
    "alerts": {
      "highHeartRate": false,
      "lowHeartRate": false,
      "thresholds": {
        "lowBpm": 45,
        "highBpm": 175
      }
    },
    "device": {
      "name": "Google Pixel Watch",
      "batteryLevel": 84,
      "pendingBufferCount": 0
    }
  }
  ```

---

## 2. Optional Authenticated OBS Studio Overlay

Pulse includes a minimalist, transparent HUD widget at `/overlay/obs` for streaming or recording in OBS Studio — **disabled by default** so health data is never public.

1. In the Pulse Dashboard, under **Authenticated OBS Overlay**, click **Enable & Issue Key**.
2. Copy the generated URL (`https://<your-app>.vercel.app/overlay/obs?token=pls_obs_...`).
3. In OBS Studio, add a **Browser Source**:
   - **URL:** Paste your authenticated `/overlay/obs?token=...` URL
   - **Width:** `320`
   - **Height:** `120`
4. Click **Disable** or **Rotate OBS Key** in the dashboard whenever your stream ends to immediately invalidate the token.
