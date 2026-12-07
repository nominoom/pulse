import type { HeartRateZone } from "./types";

export interface QuotaEvaluationInput {
  dailyRequestCount: number;
  dailyRequestLimit: number;
  dailyQuotaDate: string; // YYYY-MM-DD (UTC)
  baseUploadIntervalMs: number;
  highFreqIntervalMs: number;
  highFreqUntil: string | null;
  now?: Date;
}

export interface QuotaEvaluationResult {
  effectiveQuotaDate: string;
  nextRequestCount: number;
  quotaRemaining: number;
  utilizationRatio: number;
  allowed: boolean;
  backoffLevel: "normal" | "elevated" | "critical" | "suspended";
  recommendedIntervalMs: number;
  highFrequencyActive: boolean;
  suspendUntil: string | null;
}

export function getUtcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(date: Date = new Date()): string {
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

/**
 * Evaluates free-tier daily quota usage and computes adaptive upload intervals
 * so devices gracefully back off or pause uploads before exceeding free limits.
 */
export function evaluateQuotaAndBackoff(input: QuotaEvaluationInput): QuotaEvaluationResult {
  const now = input.now ?? new Date();
  const todayUtc = getUtcDateString(now);
  const isNewDay = input.dailyQuotaDate !== todayUtc;

  const currentCount = isNewDay ? 0 : Math.max(0, input.dailyRequestCount);
  const safeLimit = Math.max(100, input.dailyRequestLimit);

  if (currentCount >= safeLimit) {
    return {
      effectiveQuotaDate: todayUtc,
      nextRequestCount: currentCount,
      quotaRemaining: 0,
      utilizationRatio: 1,
      allowed: false,
      backoffLevel: "suspended",
      recommendedIntervalMs: 60_000,
      highFrequencyActive: false,
      suspendUntil: getNextUtcMidnightIso(now),
    };
  }

  const nextRequestCount = currentCount + 1;
  const utilizationRatio = nextRequestCount / safeLimit;
  const quotaRemaining = Math.max(0, safeLimit - nextRequestCount);

  const highFreqActive =
    Boolean(input.highFreqUntil) &&
    new Date(input.highFreqUntil as string).getTime() > now.getTime() &&
    utilizationRatio < 0.7;

  const baseInterval = Math.max(1000, input.baseUploadIntervalMs || 5000);
  const burstInterval = Math.max(1000, input.highFreqIntervalMs || 1500);

  if (utilizationRatio >= 0.85) {
    return {
      effectiveQuotaDate: todayUtc,
      nextRequestCount,
      quotaRemaining,
      utilizationRatio,
      allowed: true,
      backoffLevel: "critical",
      recommendedIntervalMs: Math.max(baseInterval * 6, 30_000),
      highFrequencyActive: false,
      suspendUntil: null,
    };
  }

  if (utilizationRatio >= 0.7) {
    return {
      effectiveQuotaDate: todayUtc,
      nextRequestCount,
      quotaRemaining,
      utilizationRatio,
      allowed: true,
      backoffLevel: "elevated",
      recommendedIntervalMs: Math.max(baseInterval * 3, 15_000),
      highFrequencyActive: false,
      suspendUntil: null,
    };
  }

  return {
    effectiveQuotaDate: todayUtc,
    nextRequestCount,
    quotaRemaining,
    utilizationRatio,
    allowed: true,
    backoffLevel: "normal",
    recommendedIntervalMs: highFreqActive ? burstInterval : baseInterval,
    highFrequencyActive: highFreqActive,
    suspendUntil: null,
  };
}

/**
 * Runs DB retention compaction at most once every 6 hours during routine ingestion.
 */
export function shouldRunCompaction(
  lastCompactionAt: string | null,
  now: Date = new Date(),
  minIntervalHours = 6
): boolean {
  if (!lastCompactionAt) {
    return true;
  }
  const lastMs = new Date(lastCompactionAt).getTime();
  if (Number.isNaN(lastMs)) {
    return true;
  }
  return now.getTime() - lastMs >= minIntervalHours * 3600 * 1000;
}

export function computeHeartRateZone(
  bpm: number,
  maxHrEstimate?: number | null,
  lowAlert = 45,
  highAlert = 175
): HeartRateZone {
  const maxHr = maxHrEstimate && maxHrEstimate >= 120 ? maxHrEstimate : 190;
  const pct = Math.round((bpm / maxHr) * 100);
  const isAlert = bpm <= lowAlert || bpm >= highAlert;

  if (pct < 55) {
    return { name: "Resting", color: "#38bdf8", percentageOfMax: pct, isAlert };
  }
  if (pct < 68) {
    return { name: "Light", color: "#10b981", percentageOfMax: pct, isAlert };
  }
  if (pct < 80) {
    return { name: "Moderate", color: "#f59e0b", percentageOfMax: pct, isAlert };
  }
  if (pct < 90) {
    return { name: "Vigorous", color: "#fb7185", percentageOfMax: pct, isAlert };
  }
  return { name: "Peak", color: "#f43f5e", percentageOfMax: pct, isAlert };
}

/**
 * Escapes CSV cells per RFC 4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n") + "\r\n";
}
