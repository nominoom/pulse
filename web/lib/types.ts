export type MetricKey =
  | "heartRate"
  | "restingHeartRate"
  | "dailySteps"
  | "dailyCalories"
  | "sleepDuration"
  | "hrv"
  | "spo2"
  | "watchBattery";

export type HeartRateSource = "health_connect" | "wear_data_layer";

export type HealthDisplayStatus =
  | "live"
  | "delayed"
  | "offline"
  | "sharing_disabled";

export interface AllowedMetricsConfig {
  heartRate: boolean;
  restingHeartRate: boolean;
  dailySteps: boolean;
  dailyCalories: boolean;
  sleepDuration: boolean;
  hrv: boolean;
  spo2: boolean;
  watchBattery: boolean;
}

export interface MetricSampleInput {
  value: number;
  measuredAt: string;
  source?: HeartRateSource;
}

export interface HealthUpdateInput {
  sharingEnabled: boolean;
  activeMode?: boolean;
  allowedMetrics: Partial<AllowedMetricsConfig>;
  metrics?: Partial<Record<MetricKey, MetricSampleInput>>;
}

export interface StoredHealthSnapshotRow {
  id: number;
  sharing_enabled: boolean;
  active_mode: boolean;

  share_heart_rate: boolean;
  share_resting_heart_rate: boolean;
  share_daily_steps: boolean;
  share_daily_calories: boolean;
  share_sleep_duration: boolean;
  share_hrv: boolean;
  share_spo2: boolean;
  share_watch_battery?: boolean;

  heart_rate_bpm: number | null;
  heart_rate_measured_at: string | null;
  heart_rate_source: HeartRateSource | null;

  resting_heart_rate_bpm: number | null;
  resting_heart_rate_measured_at: string | null;

  daily_steps: number | null;
  daily_steps_measured_at: string | null;

  daily_calories_kcal: number | null;
  daily_calories_measured_at: string | null;

  sleep_duration_minutes: number | null;
  sleep_measured_at: string | null;

  hrv_rmssd_ms: number | null;
  hrv_measured_at: string | null;

  spo2_percent: number | null;
  spo2_measured_at: string | null;

  watch_battery_percent?: number | null;
  watch_battery_measured_at?: string | null;

  latest_measured_at: string | null;
  synced_at: string | null;
}

export interface PublicMetricReading {
  value: number;
  unit: string;
  measuredAt: string;
  ageSeconds: number;
  isOutdated: boolean;
  source?: HeartRateSource;
}

export interface PublicHealthLatestResponse {
  sharingEnabled: boolean;
  status: HealthDisplayStatus;
  activeMode: boolean;
  measuredAt: string | null;
  syncedAt: string | null;
  recommendedPollMs: number;
  metrics: {
    heartRate?: PublicMetricReading;
    restingHeartRate?: PublicMetricReading;
    dailySteps?: PublicMetricReading;
    dailyCalories?: PublicMetricReading;
    sleepDuration?: PublicMetricReading;
    hrv?: PublicMetricReading;
    spo2?: PublicMetricReading;
    watchBattery?: PublicMetricReading;
  } | null;
}
