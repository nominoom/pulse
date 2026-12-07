export type MonitoringMode = "active" | "passive" | "high_frequency" | "paused";

export type SensorAccuracy = "high" | "medium" | "low" | "unreliable" | "unknown";

export type DeviceStatus = "active" | "revoked";

export interface UserProfile {
  user_id: string;
  display_name: string;
  timezone: string;
  resting_hr_baseline: number | null;
  max_hr_estimate: number | null;
  privacy_acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserPreferences {
  user_id: string;
  upload_interval_ms: number;
  high_freq_interval_ms: number;
  high_freq_until: string | null;
  retention_days: number;
  daily_request_limit: number;
  daily_request_count: number;
  daily_quota_date: string;
  low_hr_alert_bpm: number;
  high_hr_alert_bpm: number;
  obs_overlay_enabled: boolean;
  obs_token_prefix: string | null;
  baymax_enabled: boolean;
  baymax_token_prefix: string | null;
  last_compaction_at: string | null;
  last_csv_export_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegisteredDevice {
  id: string;
  user_id: string;
  device_name: string;
  device_model: string;
  token_prefix: string;
  status: DeviceStatus;
  monitoring_mode: MonitoringMode;
  battery_level: number | null;
  app_version: string | null;
  pending_buffer_count: number;
  daily_request_count: number;
  daily_quota_date: string;
  last_seen_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface MonitoringSession {
  id: string;
  user_id: string;
  device_id: string | null;
  client_session_key: string | null;
  mode: Exclude<MonitoringMode, "paused">;
  label: string | null;
  started_at: string;
  ended_at: string | null;
  min_bpm: number | null;
  max_bpm: number | null;
  avg_bpm: number | null;
  sample_count: number;
  created_at: string;
}

export interface HeartRateMeasurement {
  id: number;
  user_id: string;
  device_id: string;
  session_id: string | null;
  bpm: number;
  accuracy: SensorAccuracy;
  monitoring_mode: Exclude<MonitoringMode, "paused">;
  recorded_at: string;
  ingested_at: string;
}

export interface LatestDeviceReading {
  device_id: string;
  user_id: string;
  bpm: number;
  accuracy: SensorAccuracy;
  monitoring_mode: Exclude<MonitoringMode, "paused">;
  battery_level: number | null;
  pending_buffer_count: number;
  recorded_at: string;
  updated_at: string;
}

export interface AggregatedHeartRateStat {
  user_id: string;
  device_id: string;
  bucket_start: string;
  min_bpm: number;
  max_bpm: number;
  avg_bpm: number;
  sample_count: number;
  created_at: string;
}

export type HeartRateZoneName =
  | "Resting"
  | "Light"
  | "Moderate"
  | "Vigorous"
  | "Peak";

export interface HeartRateZone {
  name: HeartRateZoneName;
  color: string;
  percentageOfMax: number;
  isAlert: boolean;
}

export interface BaymaxTelemetrySummary {
  schemaVersion: "pulse.baymax.v1";
  generatedAt: string;
  status: "online" | "stale" | "offline";
  currentReading: {
    bpm: number;
    zone: HeartRateZoneName;
    accuracy: SensorAccuracy;
    monitoringMode: string;
    recordedAt: string;
    ageSeconds: number;
  } | null;
  recentWindow15m: {
    sampleCount: number;
    minBpm: number | null;
    maxBpm: number | null;
    avgBpm: number | null;
    trendDeltaBpm: number | null;
  };
  alerts: {
    highHeartRate: boolean;
    lowHeartRate: boolean;
    thresholds: {
      lowBpm: number;
      highBpm: number;
    };
  };
  device: {
    name: string | null;
    batteryLevel: number | null;
    pendingBufferCount: number;
  };
}
