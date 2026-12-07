import { describe, expect, it } from "vitest";
import {
  buildCsvDocument,
  computeHeartRateZone,
  evaluateQuotaAndBackoff,
  shouldRunCompaction,
} from "@/lib/free-tier";
import { ingestBatchSchema } from "@/lib/validation";

describe("Free-Tier Optimization, Adaptive Backoff, and Batch Ingestion", () => {
  const fixedNow = new Date("2026-12-07T14:00:00.000Z");

  it("uses 5s default upload interval and honors temporary high-frequency mode under 70% quota", () => {
    const standard = evaluateQuotaAndBackoff({
      dailyRequestCount: 500,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-07",
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: null,
      now: fixedNow,
    });

    expect(standard.allowed).toBe(true);
    expect(standard.backoffLevel).toBe("normal");
    expect(standard.recommendedIntervalMs).toBe(5000);
    expect(standard.nextRequestCount).toBe(501);

    const burst = evaluateQuotaAndBackoff({
      dailyRequestCount: 500,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-07",
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: "2026-12-07T14:15:00.000Z",
      now: fixedNow,
    });

    expect(burst.highFrequencyActive).toBe(true);
    expect(burst.recommendedIntervalMs).toBe(1500);
  });

  it("backs off automatically at 70% and 85% daily usage and suspends at 100%", () => {
    const elevated = evaluateQuotaAndBackoff({
      dailyRequestCount: 7000,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-07",
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: "2026-12-07T14:15:00.000Z",
      now: fixedNow,
    });

    expect(elevated.allowed).toBe(true);
    expect(elevated.backoffLevel).toBe("elevated");
    expect(elevated.highFrequencyActive).toBe(false);
    expect(elevated.recommendedIntervalMs).toBe(15000);

    const critical = evaluateQuotaAndBackoff({
      dailyRequestCount: 8600,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-07",
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: null,
      now: fixedNow,
    });

    expect(critical.allowed).toBe(true);
    expect(critical.backoffLevel).toBe("critical");
    expect(critical.recommendedIntervalMs).toBe(30000);

    const suspended = evaluateQuotaAndBackoff({
      dailyRequestCount: 10000,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-07",
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: null,
      now: fixedNow,
    });

    expect(suspended.allowed).toBe(false);
    expect(suspended.backoffLevel).toBe("suspended");
    expect(suspended.suspendUntil).toBe("2026-12-08T00:00:00.000Z");
  });

  it("resets daily request counter automatically on UTC date rollover", () => {
    const rolled = evaluateQuotaAndBackoff({
      dailyRequestCount: 10000,
      dailyRequestLimit: 10000,
      dailyQuotaDate: "2026-12-06", // Previous UTC day
      baseUploadIntervalMs: 5000,
      highFreqIntervalMs: 1500,
      highFreqUntil: null,
      now: fixedNow,
    });

    expect(rolled.allowed).toBe(true);
    expect(rolled.nextRequestCount).toBe(1);
    expect(rolled.effectiveQuotaDate).toBe("2026-12-07");
  });

  it("throttles database retention compaction to once every 6 hours", () => {
    expect(shouldRunCompaction(null, fixedNow)).toBe(true);
    expect(shouldRunCompaction("2026-12-07T10:00:00.000Z", fixedNow)).toBe(false);
    expect(shouldRunCompaction("2026-12-07T07:30:00.000Z", fixedNow)).toBe(true);
  });

  it("validates measurement batches and rejects out-of-range BPMs", () => {
    const valid = ingestBatchSchema.safeParse({
      measurements: [
        { bpm: 72, recordedAt: "2026-12-07T14:00:00Z", accuracy: "high" },
        { bpm: 74, recordedAt: "2026-12-07T14:00:02Z", accuracy: "high" },
      ],
      monitoringMode: "active",
      batteryLevel: 88,
      pendingBufferCount: 0,
    });
    expect(valid.success).toBe(true);

    const invalid = ingestBatchSchema.safeParse({
      measurements: [{ bpm: 450, recordedAt: "2026-12-07T14:00:00Z" }],
    });
    expect(invalid.success).toBe(false);
  });

  it("neutralizes spreadsheet formula injection in CSV exports and classifies HR zones", () => {
    const csv = buildCsvDocument(
      ["label", "bpm"],
      [
        ["=CMD|' /C calc'!A0", 85],
        ["Morning, Walk", 112],
      ]
    );
    expect(csv).toContain("'=CMD|' /C calc'!A0,85");
    expect(csv).toContain('"Morning, Walk",112');

    const zone = computeHeartRateZone(182, 190, 45, 175);
    expect(zone.name).toBe("Peak");
    expect(zone.isAlert).toBe(true);
  });
});
