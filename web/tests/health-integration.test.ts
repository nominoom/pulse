import { describe, expect, it } from "vitest";
import { getReassurance } from "../components/LiveHealthWidget";
import { verifySyncAuthorization } from "../lib/crypto";
import {
  computePublicPayloadEtag,
  createEmptySnapshotRow,
  mergeHealthSnapshot,
  toPublicHealthResponse,
} from "../lib/health-store";
import { healthUpdateSchema } from "../lib/validation";

describe("POST /api/health/update authentication", () => {
  const secret = "pls_sync_0123456789abcdef0123456789abcdef";

  it("accepts matching bearer token and rejects missing or invalid tokens", () => {
    expect(verifySyncAuthorization(`Bearer ${secret}`, secret)).toEqual({ ok: true });
    expect(verifySyncAuthorization("Bearer wrong_token_value_12345", secret).ok).toBe(false);
    expect(verifySyncAuthorization(null, secret).ok).toBe(false);
    expect(verifySyncAuthorization(`Basic ${secret}`, secret).ok).toBe(false);
  });

  it("fails closed with 503 when server secret is unconfigured", () => {
    const res = verifySyncAuthorization(`Bearer ${secret}`, "");
    expect(res).toEqual({
      ok: false,
      status: 503,
      error: "Server sync secret is not configured.",
    });
  });
});

describe("Strict payload validation & PII rejection", () => {
  it("rejects unexpected device identifiers, GPS coordinates, or out-of-range BPM", () => {
    const nowIso = new Date().toISOString();
    const withPii = healthUpdateSchema.safeParse({
      sharingEnabled: true,
      deviceId: "pixel-watch-serial-123",
      googleEmail: "owner@gmail.com",
      allowedMetrics: {
        heartRate: true,
        restingHeartRate: false,
        dailySteps: false,
        dailyCalories: false,
        sleepDuration: false,
        hrv: false,
        spo2: false,
      },
      metrics: {
        heartRate: { value: 72, measuredAt: nowIso },
      },
    });
    expect(withPii.success).toBe(false);

    const impossibleBpm = healthUpdateSchema.safeParse({
      sharingEnabled: true,
      allowedMetrics: {
        heartRate: true,
        restingHeartRate: false,
        dailySteps: false,
        dailyCalories: false,
        sleepDuration: false,
        hrv: false,
        spo2: false,
      },
      metrics: {
        heartRate: { value: 420, measuredAt: nowIso },
      },
    });
    expect(impossibleBpm.success).toBe(false);
  });
});

describe("Snapshot merging, outdated rejection, and kill switch", () => {
  const basePermissions = {
    heartRate: true,
    restingHeartRate: true,
    dailySteps: true,
    dailyCalories: false,
    sleepDuration: false,
    hrv: false,
    spo2: false,
  };

  it("rejects outdated measurements so older sensor timestamps never overwrite newer readings", () => {
    const newerTime = "2026-12-07T08:00:00.000Z";
    const olderTime = "2026-12-07T07:55:00.000Z";
    const syncNow = new Date("2026-12-07T08:00:05.000Z");

    const first = mergeHealthSnapshot(
      createEmptySnapshotRow(newerTime),
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: basePermissions,
        metrics: {
          heartRate: { value: 78, measuredAt: newerTime, source: "wear_data_layer" },
          dailySteps: { value: 4200, measuredAt: olderTime },
        },
      },
      syncNow
    );

    expect(first.acceptedMetrics).toEqual(["heartRate", "dailySteps"]);
    expect(first.nextRow.heart_rate_bpm).toBe(78);

    // Delayed Health Connect sync arrives with an older heart-rate reading (71 @ 07:55)
    // alongside a newer step count (4350 @ 08:00).
    const second = mergeHealthSnapshot(
      first.nextRow,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: basePermissions,
        metrics: {
          heartRate: { value: 71, measuredAt: olderTime, source: "health_connect" },
          dailySteps: { value: 4350, measuredAt: newerTime },
        },
      },
      new Date("2026-12-07T08:00:10.000Z")
    );

    expect(second.rejectedOutdated).toEqual(["heartRate"]);
    expect(second.acceptedMetrics).toEqual(["dailySteps"]);
    expect(second.nextRow.heart_rate_bpm).toBe(78);
    expect(second.nextRow.heart_rate_source).toBe("wear_data_layer");
    expect(second.nextRow.daily_steps).toBe(4350);
  });

  it("scrubs individual disabled metrics and scrubs all data immediately when kill switch is off", () => {
    const measuredAt = "2026-12-07T08:10:00.000Z";
    const now = new Date("2026-12-07T08:10:05.000Z");

    const populated = mergeHealthSnapshot(
      null,
      {
        sharingEnabled: true,
        allowedMetrics: basePermissions,
        metrics: {
          heartRate: { value: 74, measuredAt },
          restingHeartRate: { value: 58, measuredAt },
          dailySteps: { value: 6100, measuredAt },
        },
      },
      now
    );

    // Disable dailySteps sharing toggle -> daily_steps is immediately scrubbed
    const stepsDisabled = mergeHealthSnapshot(
      populated.nextRow,
      {
        sharingEnabled: true,
        allowedMetrics: { ...basePermissions, dailySteps: false },
      },
      now
    );
    expect(stepsDisabled.nextRow.daily_steps).toBeNull();
    const publicPartial = toPublicHealthResponse(stepsDisabled.nextRow, now);
    expect(publicPartial.metrics?.heartRate?.value).toBe(74);
    expect(publicPartial.metrics?.dailySteps).toBeUndefined();

    // Global kill switch -> every stored metric is wiped immediately
    const killed = mergeHealthSnapshot(
      stepsDisabled.nextRow,
      {
        sharingEnabled: false,
        allowedMetrics: basePermissions,
      },
      now
    );
    expect(killed.nextRow.heart_rate_bpm).toBeNull();
    expect(killed.nextRow.resting_heart_rate_bpm).toBeNull();

    const publicKilled = toPublicHealthResponse(killed.nextRow, now);
    expect(publicKilled).toEqual({
      sharingEnabled: false,
      status: "sharing_disabled",
      activeMode: false,
      measuredAt: null,
      syncedAt: null,
      recommendedPollMs: 60000,
      metrics: null,
    });
  });

  it("classifies live, delayed, and offline readings accurately from sensor measurement time", () => {
    const measuredIso = "2026-12-07T08:00:00.000Z";
    const { nextRow } = mergeHealthSnapshot(
      null,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: {
          heartRate: true,
          restingHeartRate: false,
          dailySteps: false,
          dailyCalories: false,
          sleepDuration: false,
          hrv: false,
          spo2: false,
        },
        metrics: {
          heartRate: { value: 82, measuredAt: measuredIso },
        },
      },
      new Date("2026-12-07T08:00:03.000Z")
    );

    // 10s after measurement -> live
    expect(
      toPublicHealthResponse(nextRow, new Date("2026-12-07T08:00:10.000Z")).status
    ).toBe("live");

    // 10m after measurement -> delayed
    expect(
      toPublicHealthResponse(nextRow, new Date("2026-12-07T08:10:00.000Z")).status
    ).toBe("delayed");

    // 60m after measurement -> offline & marked outdated
    const offline = toPublicHealthResponse(nextRow, new Date("2026-12-07T09:00:00.000Z"));
    expect(offline.status).toBe("offline");
    expect(offline.metrics?.heartRate?.isOutdated).toBe(true);
    expect(computePublicPayloadEtag(offline)).toMatch(/^W\/".+"$/);
  });

  it("preserves phone-only metrics when watch uploads partial allowedMetrics and detects unchanged payloads", () => {
    const t1 = "2026-12-07T08:00:00.000Z";
    const t2 = "2026-12-07T08:00:05.000Z";

    const fromPhone = mergeHealthSnapshot(
      null,
      {
        sharingEnabled: true,
        allowedMetrics: {
          heartRate: true,
          restingHeartRate: true,
          dailySteps: true,
          dailyCalories: true,
          sleepDuration: true,
          hrv: false,
          spo2: false,
        },
        metrics: {
          restingHeartRate: { value: 60, measuredAt: t1 },
          sleepDuration: { value: 450, measuredAt: t1 },
          dailySteps: { value: 3200, measuredAt: t1 },
        },
      },
      new Date(t1)
    );

    // Watch sends only heartRate toggle + live BPM without wiping sleep/RHR/steps
    const fromWatch = mergeHealthSnapshot(
      fromPhone.nextRow,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: { heartRate: true },
        metrics: {
          heartRate: { value: 76, measuredAt: t2, source: "wear_data_layer" },
        },
      },
      new Date(t2)
    );

    expect(fromWatch.hasMeaningfulChange).toBe(true);
    expect(fromWatch.nextRow.heart_rate_bpm).toBe(76);
    expect(fromWatch.nextRow.sleep_duration_minutes).toBe(450);
    expect(fromWatch.nextRow.resting_heart_rate_bpm).toBe(60);
    expect(fromWatch.nextRow.daily_steps).toBe(3200);

    // Identical follow-up poll has hasMeaningfulChange === false
    const duplicate = mergeHealthSnapshot(
      fromWatch.nextRow,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: { heartRate: true },
        metrics: {
          heartRate: { value: 76, measuredAt: t2, source: "wear_data_layer" },
        },
      },
      new Date("2026-12-07T08:00:10.000Z")
    );
    expect(duplicate.hasMeaningfulChange).toBe(false);
  });

  it("supports watchBattery percentage, toggle disabling, and ETag differentiation", () => {
    const measuredAt = "2026-12-09T05:00:00.000Z";
    const now = new Date("2026-12-09T05:00:04.000Z");

    const withBattery = mergeHealthSnapshot(
      null,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: { heartRate: true, watchBattery: true },
        metrics: {
          heartRate: { value: 76, measuredAt, source: "wear_data_layer" },
          watchBattery: { value: 84, measuredAt },
        },
      },
      now
    );

    expect(withBattery.acceptedMetrics).toEqual(["heartRate", "watchBattery"]);
    const pub84 = toPublicHealthResponse(withBattery.nextRow, now);
    expect(pub84.metrics?.watchBattery?.value).toBe(84);

    const lowerBattery = mergeHealthSnapshot(
      withBattery.nextRow,
      {
        sharingEnabled: true,
        activeMode: true,
        allowedMetrics: { heartRate: true, watchBattery: true },
        metrics: {
          watchBattery: { value: 83, measuredAt: "2026-12-09T05:01:00.000Z" },
        },
      },
      new Date("2026-12-09T05:01:02.000Z")
    );
    const pub83 = toPublicHealthResponse(lowerBattery.nextRow, new Date("2026-12-09T05:01:02.000Z"));
    expect(computePublicPayloadEtag(pub84)).not.toBe(computePublicPayloadEtag(pub83));

    const disabledBattery = mergeHealthSnapshot(
      lowerBattery.nextRow,
      {
        sharingEnabled: true,
        allowedMetrics: { watchBattery: false },
      },
      new Date("2026-12-09T05:01:05.000Z")
    );
    expect(disabledBattery.nextRow.watch_battery_percent).toBeNull();
    expect(
      toPublicHealthResponse(disabledBattery.nextRow, new Date("2026-12-09T05:01:05.000Z"))
        .metrics?.watchBattery
    ).toBeUndefined();
  });
});

describe("Doctor-style heart-rate reassurance", () => {
  const ts = "2026-12-07T08:00:00.000Z";

  it("reassures calmly for normal resting BPM and adapts honestly to high, outlier, delayed, or offline states", () => {
    expect(getReassurance(72, "sharing_disabled", ts)).toBeNull();

    const calm = getReassurance(72, "live", ts);
    expect(calm?.tone).toBe("calm");
    expect(calm?.message.length).toBeGreaterThan(10);

    const delayed = getReassurance(72, "delayed", ts);
    expect(delayed?.tone).toBe("calm");
    expect(delayed?.message).toMatch(/^At his last check-in: (I |[^i])/);

    const active = getReassurance(118, "live", ts);
    expect(active?.tone).toBe("gentle");

    const outlier = getReassurance(165, "live", ts);
    expect(outlier?.tone).toBe("check_in");

    const offline = getReassurance(72, "offline", ts);
    expect(offline?.tone).toBe("waiting");
  });
});
