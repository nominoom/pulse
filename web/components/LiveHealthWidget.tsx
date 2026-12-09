"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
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
    label: "Recent",
    dotClass: "bg-sky-500",
    textClass: "text-sky-700 dark:text-sky-300",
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

export type ReassuranceTone = "calm" | "gentle" | "check_in" | "waiting";

export interface Reassurance {
  message: string;
  tone: ReassuranceTone;
}

const CALM_MESSAGES = [
  "I promise he's okay. His heart is beating calm and steady.",
  "Everything looks just right. I promise he's doing well.",
  "He's okay. This is a nice, healthy resting heart rate.",
  "Nice and steady. You don't need to worry — he's alright.",
  "His heart looks relaxed and steady right now. He's fine.",
];

/**
 * Gentle, doctor-style reassurance based on the latest heart rate.
 * Stays honest: never promises he's okay when the reading is offline,
 * missing, or outside a typical range.
 */
export function getReassurance(
  bpm: number | undefined,
  status: HealthDisplayStatus,
  measuredAt: string | null
): Reassurance | null {
  if (status === "sharing_disabled") return null;

  if (bpm === undefined || status === "offline") {
    return {
      tone: "waiting",
      message:
        "No fresh reading at the moment — usually that just means his watch is charging or off his wrist.",
    };
  }

  let result: Reassurance;
  if (bpm < 40 || bpm > 150) {
    result = {
      tone: "check_in",
      message:
        "This reading is outside his usual range. It's often just a loose watch band, so feel free to check in with him.",
    };
  } else if (bpm < 55) {
    result = {
      tone: "gentle",
      message:
        "I promise he's okay. His heart is slow and steady, which is very normal while resting deeply or sleeping.",
    };
  } else if (bpm <= 100) {
    const ts = measuredAt ? Date.parse(measuredAt) : NaN;
    const index = Number.isNaN(ts) ? 0 : Math.floor(ts / 60000) % CALM_MESSAGES.length;
    result = { tone: "calm", message: CALM_MESSAGES[index] };
  } else if (bpm <= 125) {
    result = {
      tone: "gentle",
      message:
        "He's okay — his heart is just beating a little faster, likely from walking or moving around.",
    };
  } else {
    result = {
      tone: "gentle",
      message:
        "His heart is working a bit harder right now, which is completely normal during exercise or activity.",
    };
  }

  if (status === "delayed") {
    const lowered = result.message.startsWith("I ")
      ? result.message
      : `${result.message.charAt(0).toLowerCase()}${result.message.slice(1)}`;
    result = {
      ...result,
      message: `At his last check-in: ${lowered}`,
    };
  }
  return result;
}

const REASSURANCE_STYLES: Record<ReassuranceTone, string> = {
  calm: "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200",
  gentle: "border-sky-200 bg-sky-50/80 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200",
  check_in: "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
  waiting: "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400",
};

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
  const recommendedPollRef = useRef<number>(initialData?.recommendedPollMs ?? 8000);
  const etagRef = useRef<string | null>(null);
  const realtimeConnectedRef = useRef<boolean>(false);

  const clearScheduledPoll = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchLatest = useCallback(async () => {
    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (etagRef.current) {
        headers["If-None-Match"] = etagRef.current;
      }

      const response = await fetch(endpoint, {
        method: "GET",
        headers,
        cache: "no-store",
      });

      if (response.status === 304) {
        setFetchError(false);
        setNowMs(Date.now());
        return;
      }

      if (!response.ok) {
        setFetchError(true);
        recommendedPollRef.current = 20000;
        return;
      }

      const nextEtag = response.headers.get("etag");
      if (nextEtag) {
        etagRef.current = nextEtag;
      }

      const payload = (await response.json()) as PublicHealthLatestResponse;
      setData(payload);
      setFetchError(false);
      setNowMs(Date.now());
      recommendedPollRef.current = realtimeConnectedRef.current
        ? 30000
        : Math.max(3000, payload.recommendedPollMs || 12000);
    } catch {
      setFetchError(true);
      recommendedPollRef.current = 20000;
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  // Optional instant (<150ms) WebSocket push via Supabase Realtime Broadcast when public keys exist
  useEffect(() => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!supabaseUrl || !supabaseAnonKey) return;

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const channel = supabase
      .channel("pulse-live")
      .on("broadcast", { event: "snapshot" }, (msg) => {
        const incoming = msg.payload as PublicHealthLatestResponse | undefined;
        if (incoming && typeof incoming.sharingEnabled === "boolean") {
          etagRef.current = null;
          setData(incoming);
          setFetchError(false);
          setLoading(false);
          setNowMs(Date.now());
        }
      })
      .subscribe((status) => {
        realtimeConnectedRef.current = status === "SUBSCRIBED";
      });

    return () => {
      realtimeConnectedRef.current = false;
      void supabase.removeChannel(channel);
    };
  }, []);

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

  const reassurance = loading
    ? null
    : getReassurance(heartRate?.value, effectiveStatus, heartRate?.measuredAt ?? null);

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
  if (metrics?.watchBattery) {
    secondaryStats.push({
      key: "watchBattery",
      label: "Watch Battery",
      display: `${metrics.watchBattery.value}%`,
      measuredAt: metrics.watchBattery.measuredAt,
      isOutdated: metrics.watchBattery.isOutdated,
    });
  }

  return (
    <section
      aria-label="Personal health statistics"
      className={`w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-4 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 ${className}`.trim()}
    >
      {/* Top row: label + live/recent/offline/sharing-disabled indicator */}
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

          {/* Doctor-style reassurance message */}
          {reassurance && (
            <p
              role="status"
              aria-live="polite"
              className={`mt-3 rounded-md border px-3 py-2 text-sm leading-snug ${REASSURANCE_STYLES[reassurance.tone]}`}
            >
              {reassurance.message}
            </p>
          )}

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
              <span title={`Last sync: ${new Date(data.syncedAt).toLocaleString()}`}>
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
