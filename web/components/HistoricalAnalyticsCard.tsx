"use client";

import { useCallback, useState } from "react";
import { BarChart3, Clock, Download, Info } from "lucide-react";
import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonitoringSession } from "@/lib/types";

export interface HistoricalChartPoint {
  timestamp: string;
  avgBpm: number;
  minBpm: number;
  maxBpm: number;
}

type RangeOption = "1h" | "24h" | "7d" | "30d" | "90d";

interface HistoricalAnalyticsCardProps {
  initialPoints: HistoricalChartPoint[];
  sessions: MonitoringSession[];
  retentionDays: number;
  lastCsvExportAt: string | null;
  restingHrBaseline: number | null;
}

export function HistoricalAnalyticsCard({
  initialPoints,
  sessions,
  retentionDays,
  lastCsvExportAt,
  restingHrBaseline,
}: HistoricalAnalyticsCardProps) {
  const [range, setRange] = useState<RangeOption>("24h");
  const [points, setPoints] = useState<HistoricalChartPoint[]>(initialPoints);
  const [loading, setLoading] = useState(false);

  const loadRange = useCallback(async (nextRange: RangeOption) => {
    setRange(nextRange);
    setLoading(true);
    try {
      const res = await fetch(`/api/history?range=${nextRange}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        setPoints(json.points ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const minVal =
    points.length > 0 ? Math.min(...points.map((p) => p.minBpm)) : null;
  const maxVal =
    points.length > 0 ? Math.max(...points.map((p) => p.maxBpm)) : null;
  const avgVal =
    points.length > 0
      ? Math.round(
          points.reduce((acc, p) => acc + p.avgBpm, 0) / points.length
        )
      : null;

  const formattedChartData = points.map((p) => {
    const d = new Date(p.timestamp);
    const label =
      range === "1h" || range === "24h"
        ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString([], { month: "short", day: "numeric" });
    return {
      ...p,
      label,
    };
  });

  const exportNeedsReminder =
    !lastCsvExportAt ||
    Date.now() - Date.parse(lastCsvExportAt) >
      Math.max(1, retentionDays - 1) * 24 * 3600 * 1000;

  return (
    <section className="rounded-2xl border border-pulse-border bg-pulse-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Historical Trends & 1-Minute Statistics
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-pulse-border bg-pulse-bg p-0.5 text-xs">
            {(["1h", "24h", "7d", "30d", "90d"] as RangeOption[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => void loadRange(opt)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  range === opt
                    ? "bg-pulse-elevated text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <a
            href={`/api/export/csv?dataset=raw&days=${retentionDays}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-bg px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-pulse-elevated"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            <span>Export Raw CSV ({retentionDays}d)</span>
          </a>

          <a
            href="/api/export/csv?dataset=aggregated&days=90"
            className="inline-flex items-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-bg px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-pulse-elevated"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" />
            <span>Export 1m Stats CSV</span>
          </a>
        </div>
      </div>

      {exportNeedsReminder && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-sky-400" />
            <span>
              Free-tier storage optimization compacts raw measurements older than{" "}
              <strong>{retentionDays} days</strong> into 1-minute statistics.
              Download a Raw CSV archive anytime to keep full-resolution samples.
            </span>
          </div>
          <a
            href={`/api/export/csv?dataset=raw&days=${retentionDays}`}
            className="shrink-0 font-semibold text-sky-300 underline hover:text-white"
          >
            Download Raw Backup
          </a>
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-pulse-border bg-pulse-bg/60 p-3.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            Window Average
          </span>
          <p className="mt-1 tabular-nums text-2xl font-semibold text-white">
            {avgVal !== null ? `${avgVal}` : "—"}{" "}
            <span className="text-xs font-normal text-slate-400">BPM</span>
          </p>
        </div>
        <div className="rounded-xl border border-pulse-border bg-pulse-bg/60 p-3.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            Minimum
          </span>
          <p className="mt-1 tabular-nums text-2xl font-semibold text-emerald-400">
            {minVal !== null ? `${minVal}` : "—"}{" "}
            <span className="text-xs font-normal text-slate-400">BPM</span>
          </p>
        </div>
        <div className="rounded-xl border border-pulse-border bg-pulse-bg/60 p-3.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            Peak
          </span>
          <p className="mt-1 tabular-nums text-2xl font-semibold text-rose-400">
            {maxVal !== null ? `${maxVal}` : "—"}{" "}
            <span className="text-xs font-normal text-slate-400">BPM</span>
          </p>
        </div>
        <div className="rounded-xl border border-pulse-border bg-pulse-bg/60 p-3.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            Resting Baseline
          </span>
          <p className="mt-1 tabular-nums text-2xl font-semibold text-sky-400">
            {restingHrBaseline !== null ? `${restingHrBaseline}` : "—"}{" "}
            <span className="text-xs font-normal text-slate-400">BPM</span>
          </p>
        </div>
      </div>

      <div className="mt-5 h-64 w-full rounded-xl border border-pulse-border bg-pulse-bg/40 p-4">
        {loading ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-400">
            Loading {range} telemetry window…
          </div>
        ) : formattedChartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={formattedChartData}
              margin={{ top: 8, right: 10, left: -18, bottom: 0 }}
            >
              <defs>
                <linearGradient id="pulseHistBand" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                minTickGap={36}
              />
              <YAxis
                domain={["dataMin - 8", "dataMax + 8"]}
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
              />
              <Area
                type="monotone"
                dataKey="maxBpm"
                name="Peak BPM"
                stroke="none"
                fill="url(#pulseHistBand)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="avgBpm"
                name="Avg BPM"
                stroke="#38bdf8"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="minBpm"
                name="Min BPM"
                stroke="#10b981"
                strokeWidth={1.25}
                strokeDasharray="3 3"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            No historical measurements recorded in the selected {range} range.
          </div>
        )}
      </div>

      {sessions.length > 0 && (
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              <span>Recent Monitoring Sessions</span>
            </h3>
            <a
              href="/api/export/csv?dataset=sessions&days=90"
              className="text-xs text-slate-400 underline hover:text-white"
            >
              Export Sessions CSV
            </a>
          </div>
          <div className="overflow-x-auto rounded-xl border border-pulse-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-pulse-border bg-pulse-bg/80 text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Started</th>
                  <th className="px-4 py-2.5 font-medium">Mode</th>
                  <th className="px-4 py-2.5 font-medium">Avg / Min / Max</th>
                  <th className="px-4 py-2.5 font-medium">Samples</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pulse-border bg-pulse-bg/30">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 text-slate-200">
                      {new Date(s.started_at).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-slate-300">
                      {s.mode.replace("_", " ")}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-200">
                      {s.avg_bpm ?? "—"} / {s.min_bpm ?? "—"} / {s.max_bpm ?? "—"}{" "}
                      BPM
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-400">
                      {s.sample_count.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
