"use client";

import {
  Activity,
  AlertTriangle,
  Battery,
  Heart,
  Layers,
  PauseCircle,
  Play,
  Radio,
} from "lucide-react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { computeHeartRateZone } from "@/lib/free-tier";
import type {
  LiveWaveformPoint,
  RealtimeStatus,
} from "@/hooks/useLatestHeartRateRealtime";
import type { LatestDeviceReading } from "@/lib/types";

interface LiveHeartRateCardProps {
  reading: LatestDeviceReading | null;
  waveform: LiveWaveformPoint[];
  realtimeStatus: RealtimeStatus;
  onResumeRealtime: () => void;
  maxHrEstimate: number | null;
  lowAlertBpm: number;
  highAlertBpm: number;
}

export function LiveHeartRateCard({
  reading,
  waveform,
  realtimeStatus,
  onResumeRealtime,
  maxHrEstimate,
  lowAlertBpm,
  highAlertBpm,
}: LiveHeartRateCardProps) {
  const zone = reading
    ? computeHeartRateZone(
        reading.bpm,
        maxHrEstimate,
        lowAlertBpm,
        highAlertBpm
      )
    : null;

  const ageSeconds = reading
    ? Math.max(
        0,
        Math.round((Date.now() - Date.parse(reading.recorded_at)) / 1000)
      )
    : null;

  const isOnline = ageSeconds !== null && ageSeconds <= 30;
  const isSuspended = realtimeStatus.startsWith("suspended");

  const beatDurationSec =
    reading && reading.bpm > 0
      ? Math.max(0.35, Math.min(2.0, 60 / reading.bpm)).toFixed(2)
      : "1.2";

  return (
    <section className="rounded-2xl border border-pulse-border bg-pulse-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-rose-400" />
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Live Heart Rate Stream
          </h2>
          <span className="rounded-full border border-pulse-border bg-pulse-bg px-2.5 py-0.5 text-[11px] text-slate-400">
            latest_device_readings only
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isSuspended ? (
            <button
              type="button"
              onClick={onResumeRealtime}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
            >
              <Play className="h-3 w-3" />
              <span>Realtime Paused (Save Quota) • Resume</span>
            </button>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                realtimeStatus === "connected"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : realtimeStatus === "connecting"
                    ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                    : "border-slate-600 bg-slate-800 text-slate-300"
              }`}
            >
              <Radio className="h-3 w-3" />
              <span>
                {realtimeStatus === "connected"
                  ? "Realtime Subscribed"
                  : realtimeStatus === "connecting"
                    ? "Connecting…"
                    : "Channel Idle"}
              </span>
            </span>
          )}
        </div>
      </div>

      {zone?.isAlert && reading && (
        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>
            Heart rate threshold alert: <strong>{reading.bpm} BPM</strong> is
            outside your configured range ({lowAlertBpm}–{highAlertBpm} BPM).
          </span>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-xl border border-pulse-border bg-pulse-bg/60 p-5 lg:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Current BPM
              </p>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="tabular-nums text-6xl font-bold tracking-tight text-white">
                  {reading ? reading.bpm : "--"}
                </span>
                <span className="text-sm font-medium text-slate-400">BPM</span>
              </div>
            </div>

            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10"
              title={isOnline ? "Active telemetry" : "Waiting for watch"}
            >
              <Heart
                className="h-6 w-6 text-rose-500"
                style={
                  isOnline
                    ? {
                        animation: `heartbeat ${beatDurationSec}s ease-in-out infinite`,
                      }
                    : undefined
                }
                fill={isOnline ? "currentColor" : "none"}
              />
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {zone ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: `${zone.color}1F`,
                  color: zone.color,
                  border: `1px solid ${zone.color}4D`,
                }}
              >
                {zone.name} Zone • {zone.percentageOfMax}% Max
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-pulse-border bg-pulse-surface px-2.5 py-1 text-xs text-slate-400">
                <PauseCircle className="h-3.5 w-3.5" />
                Awaiting first Wear OS batch
              </span>
            )}

            {reading && (
              <span className="rounded-md border border-pulse-border bg-pulse-surface px-2.5 py-1 text-xs capitalize text-slate-300">
                Mode: {reading.monitoring_mode.replace("_", " ")}
              </span>
            )}
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-pulse-border pt-4 text-xs">
            <div>
              <span className="text-slate-500">Sensor</span>
              <p className="mt-0.5 font-medium capitalize text-slate-200">
                {reading?.accuracy ?? "—"}
              </p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Battery className="h-3 w-3" /> Watch
              </span>
              <p className="mt-0.5 tabular-nums font-medium text-slate-200">
                {reading?.battery_level !== null &&
                reading?.battery_level !== undefined
                  ? `${reading.battery_level}%`
                  : "—"}
              </p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Layers className="h-3 w-3" /> Buffer
              </span>
              <p className="mt-0.5 tabular-nums font-medium text-slate-200">
                {reading ? `${reading.pending_buffer_count} queued` : "—"}
              </p>
            </div>
          </div>

          <p className="mt-3 text-[11px] text-slate-500">
            {reading
              ? `Last reading recorded ${new Date(
                  reading.recorded_at
                ).toLocaleTimeString()} (${
                  isOnline ? "live" : `${ageSeconds}s ago`
                })`
              : "Pair your Google Pixel Watch to begin streaming over HTTPS."}
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-pulse-border bg-pulse-bg/40 p-4 lg:col-span-7">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>Recent Live Waveform (last 60 updates)</span>
            <span className="tabular-nums">
              {waveform.length > 0
                ? `${Math.min(...waveform.map((w) => w.bpm))}–${Math.max(
                    ...waveform.map((w) => w.bpm)
                  )} BPM`
                : "No samples yet"}
            </span>
          </div>

          <div className="h-56 w-full">
            {waveform.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={waveform}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="pulseLiveGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={32}
                  />
                  <YAxis
                    domain={["dataMin - 6", "dataMax + 6"]}
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#11151f",
                      borderColor: "#22293a",
                      borderRadius: "0.75rem",
                      fontSize: "12px",
                    }}
                    formatter={(val: number) => [`${val} BPM`, "Heart Rate"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="bpm"
                    stroke="#f43f5e"
                    strokeWidth={2}
                    fill="url(#pulseLiveGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-pulse-border text-xs text-slate-500">
                Incoming live measurements will render here automatically
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
