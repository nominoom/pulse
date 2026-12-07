import type {
  HealthDisplayStatus,
  HealthUpdateInput,
  MetricKey,
  PublicHealthLatestResponse,
  PublicMetricReading,
  StoredHealthSnapshotRow,
} from "./types";

const LIVE_THRESHOLD_SECONDS = 90;
const DELAYED_THRESHOLD_SECONDS = 45 * 60; // 45 minutes for continuous/periodic watch sync
const DAILY_METRIC_OUTDATED_SECONDS = 36 * 60 * 60; // 36 hours for once-daily metrics (sleep, RHR)

export function createEmptySnapshotRow(nowIso = new Date().toISOString()): StoredHealthSnapshotRow {
  return {
    id: 1,
    sharing_enabled: false,
    active_mode: false,
    share_heart_rate: true,
    share_resting_heart_rate: false,
    share_daily_steps: false,
    share_daily_calories: false,
    share_sleep_duration: false,
    share_hrv: false,
    share_spo2: false,
    heart_rate_bpm: null,
    heart_rate_measured_at: null,
    heart_rate_source: null,
    resting_heart_rate_bpm: null,
    resting_heart_rate_measured_at: null,
    daily_steps: null,
    daily_steps_measured_at: null,
    daily_calories_kcal: null,
    daily_calories_measured_at: null,
    sleep_duration_minutes: null,
    sleep_measured_at: null,
    hrv_rmssd_ms: null,
    hrv_measured_at: null,
    spo2_percent: null,
    spo2_measured_at: null,
    latest_measured_at: null,
    synced_at: nowIso,
  };
}

function isOutdatedAgainstExisting(incomingIso: string, existingIso: string | null): boolean {
  if (!existingIso) return false;
  const incomingMs = Date.parse(incomingIso);
  const existingMs = Date.parse(existingIso);
  if (Number.isNaN(incomingMs) || Number.isNaN(existingMs)) return false;
  return incomingMs < existingMs;
}

function computeLatestMeasuredAt(row: StoredHealthSnapshotRow): string | null {
  const candidates: Array<string | null> = [
    row.share_heart_rate ? row.heart_rate_measured_at : null,
    row.share_resting_heart_rate ? row.resting_heart_rate_measured_at : null,
    row.share_daily_steps ? row.daily_steps_measured_at : null,
    row.share_daily_calories ? row.daily_calories_measured_at : null,
    row.share_sleep_duration ? row.sleep_measured_at : null,
    row.share_hrv ? row.hrv_measured_at : null,
    row.share_spo2 ? row.spo2_measured_at : null,
  ];

  let latestMs = -1;
  let latestIso: string | null = null;
  for (const iso of candidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }
  return latestIso;
}

/**
 * Merges a validated phone update into the single stored snapshot row:
 * - Kill switch (`sharingEnabled === false`) scrubs all stored metric values immediately.
 * - Disabled metric toggles scrub those specific metrics immediately.
 * - Rejects outdated readings whose `measuredAt` is older than the currently stored reading.
 */
export function mergeHealthSnapshot(
  existing: StoredHealthSnapshotRow | null,
  input: HealthUpdateInput,
  now = new Date()
): {
  nextRow: StoredHealthSnapshotRow;
  acceptedMetrics: MetricKey[];
  rejectedOutdated: MetricKey[];
} {
  const nowIso = now.toISOString();
  const base = existing ?? createEmptySnapshotRow(nowIso);

  // Sharing kill switch: remove all publicly stored statistics immediately.
  if (!input.sharingEnabled) {
    const scrubbed: StoredHealthSnapshotRow = {
      ...createEmptySnapshotRow(nowIso),
      sharing_enabled: false,
      active_mode: false,
      share_heart_rate: input.allowedMetrics.heartRate,
      share_resting_heart_rate: input.allowedMetrics.restingHeartRate,
      share_daily_steps: input.allowedMetrics.dailySteps,
      share_daily_calories: input.allowedMetrics.dailyCalories,
      share_sleep_duration: input.allowedMetrics.sleepDuration,
      share_hrv: input.allowedMetrics.hrv,
      share_spo2: input.allowedMetrics.spo2,
      synced_at: nowIso,
    };
    return {
      nextRow: scrubbed,
      acceptedMetrics: [],
      rejectedOutdated: [],
    };
  }

  const nextRow: StoredHealthSnapshotRow = {
    ...base,
    id: 1,
    sharing_enabled: true,
    active_mode: Boolean(input.activeMode),
    share_heart_rate: input.allowedMetrics.heartRate,
    share_resting_heart_rate: input.allowedMetrics.restingHeartRate,
    share_daily_steps: input.allowedMetrics.dailySteps,
    share_daily_calories: input.allowedMetrics.dailyCalories,
    share_sleep_duration: input.allowedMetrics.sleepDuration,
    share_hrv: input.allowedMetrics.hrv,
    share_spo2: input.allowedMetrics.spo2,
    synced_at: nowIso,
  };

  const acceptedMetrics: MetricKey[] = [];
  const rejectedOutdated: MetricKey[] = [];
  const m = input.metrics ?? {};

  // 1. Heart rate
  if (!input.allowedMetrics.heartRate) {
    nextRow.heart_rate_bpm = null;
    nextRow.heart_rate_measured_at = null;
    nextRow.heart_rate_source = null;
  } else if (m.heartRate) {
    if (isOutdatedAgainstExisting(m.heartRate.measuredAt, base.heart_rate_measured_at)) {
      rejectedOutdated.push("heartRate");
    } else {
      nextRow.heart_rate_bpm = m.heartRate.value;
      nextRow.heart_rate_measured_at = new Date(m.heartRate.measuredAt).toISOString();
      nextRow.heart_rate_source = m.heartRate.source ?? "health_connect";
      acceptedMetrics.push("heartRate");
    }
  }

  // 2. Resting heart rate
  if (!input.allowedMetrics.restingHeartRate) {
    nextRow.resting_heart_rate_bpm = null;
    nextRow.resting_heart_rate_measured_at = null;
  } else if (m.restingHeartRate) {
    if (isOutdatedAgainstExisting(m.restingHeartRate.measuredAt, base.resting_heart_rate_measured_at)) {
      rejectedOutdated.push("restingHeartRate");
    } else {
      nextRow.resting_heart_rate_bpm = m.restingHeartRate.value;
      nextRow.resting_heart_rate_measured_at = new Date(m.restingHeartRate.measuredAt).toISOString();
      acceptedMetrics.push("restingHeartRate");
    }
  }

  // 3. Daily steps
  if (!input.allowedMetrics.dailySteps) {
    nextRow.daily_steps = null;
    nextRow.daily_steps_measured_at = null;
  } else if (m.dailySteps) {
    if (isOutdatedAgainstExisting(m.dailySteps.measuredAt, base.daily_steps_measured_at)) {
      rejectedOutdated.push("dailySteps");
    } else {
      nextRow.daily_steps = m.dailySteps.value;
      nextRow.daily_steps_measured_at = new Date(m.dailySteps.measuredAt).toISOString();
      acceptedMetrics.push("dailySteps");
    }
  }

  // 4. Daily calories
  if (!input.allowedMetrics.dailyCalories) {
    nextRow.daily_calories_kcal = null;
    nextRow.daily_calories_measured_at = null;
  } else if (m.dailyCalories) {
    if (isOutdatedAgainstExisting(m.dailyCalories.measuredAt, base.daily_calories_measured_at)) {
      rejectedOutdated.push("dailyCalories");
    } else {
      nextRow.daily_calories_kcal = m.dailyCalories.value;
      nextRow.daily_calories_measured_at = new Date(m.dailyCalories.measuredAt).toISOString();
      acceptedMetrics.push("dailyCalories");
    }
  }

  // 5. Previous night's sleep duration
  if (!input.allowedMetrics.sleepDuration) {
    nextRow.sleep_duration_minutes = null;
    nextRow.sleep_measured_at = null;
  } else if (m.sleepDuration) {
    if (isOutdatedAgainstExisting(m.sleepDuration.measuredAt, base.sleep_measured_at)) {
      rejectedOutdated.push("sleepDuration");
    } else {
      nextRow.sleep_duration_minutes = m.sleepDuration.value;
      nextRow.sleep_measured_at = new Date(m.sleepDuration.measuredAt).toISOString();
      acceptedMetrics.push("sleepDuration");
    }
  }

  // 6. HRV (RMSSD)
  if (!input.allowedMetrics.hrv) {
    nextRow.hrv_rmssd_ms = null;
    nextRow.hrv_measured_at = null;
  } else if (m.hrv) {
    if (isOutdatedAgainstExisting(m.hrv.measuredAt, base.hrv_measured_at)) {
      rejectedOutdated.push("hrv");
    } else {
      nextRow.hrv_rmssd_ms = Math.round(m.hrv.value * 10) / 10;
      nextRow.hrv_measured_at = new Date(m.hrv.measuredAt).toISOString();
      acceptedMetrics.push("hrv");
    }
  }

  // 7. Blood oxygen saturation (SpO2)
  if (!input.allowedMetrics.spo2) {
    nextRow.spo2_percent = null;
    nextRow.spo2_measured_at = null;
  } else if (m.spo2) {
    if (isOutdatedAgainstExisting(m.spo2.measuredAt, base.spo2_measured_at)) {
      rejectedOutdated.push("spo2");
    } else {
      nextRow.spo2_percent = Math.round(m.spo2.value * 10) / 10;
      nextRow.spo2_measured_at = new Date(m.spo2.measuredAt).toISOString();
      acceptedMetrics.push("spo2");
    }
  }

  nextRow.latest_measured_at = computeLatestMeasuredAt(nextRow);

  return {
    nextRow,
    acceptedMetrics,
    rejectedOutdated,
  };
}

function buildPublicMetric(
  value: number | null,
  measuredAt: string | null,
  enabled: boolean,
  unit: string,
  outdatedThresholdSeconds: number,
  nowMs: number,
  source?: "health_connect" | "wear_data_layer" | null
): PublicMetricReading | undefined {
  if (!enabled || value === null || !measuredAt) {
    return undefined;
  }
  const measuredMs = Date.parse(measuredAt);
  if (Number.isNaN(measuredMs)) {
    return undefined;
  }
  const ageSeconds = Math.max(0, Math.floor((nowMs - measuredMs) / 1000));
  const reading: PublicMetricReading = {
    value: Number(value),
    unit,
    measuredAt: new Date(measuredMs).toISOString(),
    ageSeconds,
    isOutdated: ageSeconds > outdatedThresholdSeconds,
  };
  if (source) {
    reading.source = source;
  }
  return reading;
}

/**
 * Formats the single database row into a sanitized public payload containing
 * ONLY approved metrics, actual sensor measurement timestamps, and honest
 * live/delayed/offline/sharing_disabled classification.
 */
export function toPublicHealthResponse(
  row: StoredHealthSnapshotRow | null,
  now = new Date()
): PublicHealthLatestResponse {
  if (!row || !row.sharing_enabled) {
    return {
      sharingEnabled: false,
      status: "sharing_disabled",
      activeMode: false,
      measuredAt: null,
      syncedAt: null,
      recommendedPollMs: 60000,
      metrics: null,
    };
  }

  const nowMs = now.getTime();
  const heartRate = buildPublicMetric(
    row.heart_rate_bpm,
    row.heart_rate_measured_at,
    row.share_heart_rate,
    "bpm",
    DELAYED_THRESHOLD_SECONDS,
    nowMs,
    row.heart_rate_source
  );
  const restingHeartRate = buildPublicMetric(
    row.resting_heart_rate_bpm,
    row.resting_heart_rate_measured_at,
    row.share_resting_heart_rate,
    "bpm",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );
  const dailySteps = buildPublicMetric(
    row.daily_steps,
    row.daily_steps_measured_at,
    row.share_daily_steps,
    "steps",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );
  const dailyCalories = buildPublicMetric(
    row.daily_calories_kcal,
    row.daily_calories_measured_at,
    row.share_daily_calories,
    "kcal",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );
  const sleepDuration = buildPublicMetric(
    row.sleep_duration_minutes,
    row.sleep_measured_at,
    row.share_sleep_duration,
    "min",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );
  const hrv = buildPublicMetric(
    row.hrv_rmssd_ms !== null ? Number(row.hrv_rmssd_ms) : null,
    row.hrv_measured_at,
    row.share_hrv,
    "ms",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );
  const spo2 = buildPublicMetric(
    row.spo2_percent !== null ? Number(row.spo2_percent) : null,
    row.spo2_measured_at,
    row.share_spo2,
    "%",
    DAILY_METRIC_OUTDATED_SECONDS,
    nowMs
  );

  const metricsObj: NonNullable<PublicHealthLatestResponse["metrics"]> = {};
  if (heartRate) metricsObj.heartRate = heartRate;
  if (restingHeartRate) metricsObj.restingHeartRate = restingHeartRate;
  if (dailySteps) metricsObj.dailySteps = dailySteps;
  if (dailyCalories) metricsObj.dailyCalories = dailyCalories;
  if (sleepDuration) metricsObj.sleepDuration = sleepDuration;
  if (hrv) metricsObj.hrv = hrv;
  if (spo2) metricsObj.spo2 = spo2;

  const hasAnyMetric = Object.keys(metricsObj).length > 0;
  const primaryMeasuredAt = heartRate?.measuredAt ?? computeLatestMeasuredAt(row);

  let status: HealthDisplayStatus = "offline";
  if (hasAnyMetric && primaryMeasuredAt) {
    const primaryAgeSeconds = Math.max(0, Math.floor((nowMs - Date.parse(primaryMeasuredAt)) / 1000));
    if (primaryAgeSeconds <= LIVE_THRESHOLD_SECONDS) {
      status = "live";
    } else if (primaryAgeSeconds <= DELAYED_THRESHOLD_SECONDS) {
      status = "delayed";
    } else {
      status = "offline";
    }
  }

  const recommendedPollMs =
    row.active_mode && status === "live"
      ? 5000
      : status === "live" || status === "delayed"
        ? 20000
        : 60000;

  return {
    sharingEnabled: true,
    status,
    activeMode: row.active_mode,
    measuredAt: primaryMeasuredAt,
    syncedAt: row.synced_at,
    recommendedPollMs,
    metrics: hasAnyMetric ? metricsObj : null,
  };
}
