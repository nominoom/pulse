"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { HealthDisplayStatus, PublicHealthLatestResponse } from "@/lib/types";

export interface LiveHealthWidgetProps {
  /** URL of GET /api/health/latest (defaults to same-origin `/api/health/latest`) */
  endpoint?: string;
  /** Optional initial server-fetched snapshot to avoid initial loading flash */
  initialData?: PublicHealthLatestResponse | null;
  /** Optional CSS classes for positioning inside a parent layout */
  className?: string;
}

const STATUS_META: Record<
  HealthDisplayStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  live: {
    label: "Live",
    dotClass: "bg-emerald-500",
    textClass: "text-zinc-700 dark:text-zinc-300",
  },
  delayed: {
    label: "Delayed",
    dotClass: "bg-amber-500",
    textClass: "text-amber-700 dark:text-amber-400",
  },
  offline: {
    label: "Offline",
    dotClass: "bg-zinc-400 dark:bg-zinc-600",
    textClass: "text-zinc-500 dark:text-zinc-400",
  },
  sharing_disabled: {
    label: "Sharing disabled",
    dotClass: "bg-zinc-300 dark:bg-zinc-700",
    textClass: "text-zinc-500 dark:text-zinc-400",
  },
};

export function formatRelativeAge(isoTimestamp: string | null, nowMs: number): string {
  if (!isoTimestamp) return "—";
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return "—";
  const seconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatSleepDuration(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (hrs <= 0) return `${mins}m`;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function LiveHealthWidget({
  endpoint = "/api/health/latest",
  initialData = null,
  className = "",
}: LiveHealthWidgetProps) {
  const [data, setData] = useState<PublicHealthLatestResponse | null>(initialData);
  const [loading, setLoading] = useState<boolean>(initialData === null);
  const [fetchError, setFetchError] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recommendedPollRef = useRef<number>(initialData?.recommendedPollMs ?? 15000);

  const clearScheduledPoll = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchLatest = useCallback(async () => {
    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        setFetchError(true);
        recommendedPollRef.current = 30000;
        return;
      }

      const payload = (await response.json()) as PublicHealthLatestResponse;
      setData(payload);
      setFetchError(false);
      setNowMs(Date.now());
      recommendedPollRef.current = Math.max(5000, payload.recommendedPollMs || 20000);
    } catch {
      setFetchError(true);
      recommendedPollRef.current = 30000;
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    let cancelled = false;

    const scheduleNext = () => {
      clearScheduledPoll();
      if (cancelled || document.visibilityState === "hidden") {
        return;
      }
      pollTimerRef.current = setTimeout(async () => {
        if (cancelled || document.visibilityState === "hidden") return;
        await fetchLatest();
        scheduleNext();
      }, recommendedPollRef.current);
    };

    const runInitialAndSchedule = async () => {
      if (initialData === null) {
        await fetchLatest();
      }
      scheduleNext();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchLatest().then(scheduleNext);
      } else {
        clearScheduledPoll();
      }
    };

    void runInitialAndSchedule();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Light local clock tick to keep relative timestamps accurate between network polls
    const ageTicker = setInterval(() => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearScheduledPoll();
      clearInterval(ageTicker);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [clearScheduledPoll, fetchLatest, initialData]);

  const effectiveStatus: HealthDisplayStatus = fetchError
    ? "offline"
    : data?.status ?? "offline";
  const statusMeta = STATUS_META[effectiveStatus];
  const metrics = data?.sharingEnabled ? data.metrics : null;
  const heartRate = metrics?.heartRate;

  // Pace heart animation slightly to real BPM when live (clamped 0.55s–1.5s)
  const pulseDurationSeconds =
    effectiveStatus === "live" && heartRate?.value
      ? Math.min(1.5, Math.max(0.55, 60 / heartRate.value))
      : undefined;

  const secondaryStats: Array<{
    key: string;
    label: string;
    display: string;
    measuredAt: string;
    isOutdated: boolean;
  }> = [];

  if (metrics?.restingHeartRate) {
    secondaryStats.push({
      key: "rhr",
      label: "Resting HR",
      display: `${metrics.restingHeartRate.value} bpm`,
      measuredAt: metrics.restingHeartRate.measuredAt,
      isOutdated: metrics.restingHeartRate.isOutdated,
    });
  }
  if (metrics?.dailySteps) {
    secondaryStats.push({
      key: "steps",
      label: "Steps",
      display: metrics.dailySteps.value.toLocaleString(),
      measuredAt: metrics.dailySteps.measuredAt,
      isOutdated: metrics.dailySteps.isOutdated,
    });
  }
  if (metrics?.dailyCalories) {
    secondaryStats.push({
      key: "calories",
      label: "Calories",
      display: `${metrics.dailyCalories.value.toLocaleString()} kcal`,
      measuredAt: metrics.dailyCalories.measuredAt,
      isOutdated: metrics.dailyCalories.isOutdated,
    });
  }
  if (metrics?.sleepDuration) {
    secondaryStats.push({
      key: "sleep",
      label: "Sleep",
      display: formatSleepDuration(metrics.sleepDuration.value),
      measuredAt: metrics.sleepDuration.measuredAt,
      isOutdated: metrics.sleepDuration.isOutdated,
    });
  }
  if (metrics?.hrv) {
    secondaryStats.push({
      key: "hrv",
      label: "HRV",
      display: `${metrics.hrv.value} ms`,
      measuredAt: metrics.hrv.measuredAt,
      isOutdated: metrics.hrv.isOutdated,
    });
  }
  if (metrics?.spo2) {
    secondaryStats.push({
      key: "spo2",
      label: "SpO2",
      display: `${metrics.spo2.value}%`,
      measuredAt: metrics.spo2.measuredAt,
      isOutdated: metrics.spo2.isOutdated,
    });
  }

  return (
    <section
      aria-label="Personal health statistics"
      className={`w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-4 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 ${className}`.trim()}
    >
      {/* Top row: label + live/delayed/offline/sharing-disabled indicator */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-500 dark:text-zinc-400">
          Health Telemetry
        </span>
        <span className={`inline-flex items-center gap-1.5 font-medium ${statusMeta.textClass}`}>
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`}
          />
          {loading ? "Checking…" : statusMeta.label}
        </span>
      </div>

      {/* Primary reading or sharing-disabled message */}
      {!loading && data?.sharingEnabled === false ? (
        <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
          Public health sharing is currently turned off.
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-baseline justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                style={
                  pulseDurationSeconds
                    ? { animationDuration: `${pulseDurationSeconds.toFixed(2)}s` }
                    : undefined
                }
                className={`h-5 w-5 shrink-0 ${
                  effectiveStatus === "live"
                    ? "animate-subtle-pulse fill-rose-500 text-rose-500"
                    : effectiveStatus === "delayed"
                      ? "fill-rose-500/75 text-rose-500/75"
                      : "fill-none stroke-current text-zinc-400 dark:text-zinc-600"
                }`}
                strokeWidth={1.8}
              >
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </svg>

              {heartRate ? (
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={`tabular-nums text-2xl font-semibold tracking-tight ${
                      heartRate.isOutdated || effectiveStatus === "offline"
                        ? "text-zinc-500 dark:text-zinc-400"
                        : "text-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    {heartRate.value}
                  </span>
                  <span className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    BPM
                  </span>
                </div>
              ) : (
                <span className="text-sm text-zinc-500 dark:text-zinc-400">
                  {loading ? "Loading…" : "Heart rate unavailable"}
                </span>
              )}
            </div>

            {data?.measuredAt && (
              <time
                dateTime={data.measuredAt}
                title={`Measured at ${new Date(data.measuredAt).toLocaleString()}`}
                className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400"
              >
                {effectiveStatus === "offline" ? "Outdated · " : ""}
                {formatRelativeAge(data.measuredAt, nowMs)}
              </time>
            )}
          </div>

          {/* Optional secondary enabled metrics */}
          {secondaryStats.length > 0 && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-zinc-100 pt-3 text-xs dark:border-zinc-800/80">
              {secondaryStats.map((item) => (
                <div
                  key={item.key}
                  className="flex items-baseline justify-between gap-2"
                  title={`Measured ${new Date(item.measuredAt).toLocaleString()}`}
                >
                  <dt className="text-zinc-500 dark:text-zinc-400">{item.label}</dt>
                  <dd
                    className={`tabular-nums font-medium ${
                      item.isOutdated
                        ? "text-zinc-400 dark:text-zinc-500"
                        : "text-zinc-800 dark:text-zinc-200"
                    }`}
                  >
                    {item.display}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {/* Footer timestamp clarification */}
          {data?.syncedAt && (
            <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2 text-[11px] text-zinc-400 dark:border-zinc-800/80 dark:text-zinc-500">
              <span>
                {heartRate?.source === "wear_data_layer"
                  ? "Pixel Watch direct"
                  : "Health Connect"}
              </span>
              <span title={`Last phone sync: ${new Date(data.syncedAt).toLocaleString()}`}>
                Synced {formatRelativeAge(data.syncedAt, nowMs)}
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default LiveHealthWidget;
