"use client";

import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import type { HeartRateZone } from "@/lib/types";

interface ObsReadingSnapshot {
  bpm: number;
  accuracy: string;
  monitoringMode: string;
  recordedAt: string;
  zone: HeartRateZone;
}

interface ObsOverlayClientProps {
  initialReading: ObsReadingSnapshot | null;
  obsToken: string | null;
  pollIntervalMs?: number;
}

export function ObsOverlayClient({
  initialReading,
  obsToken,
  pollIntervalMs = 5000,
}: ObsOverlayClientProps) {
  const [reading, setReading] = useState<ObsReadingSnapshot | null>(
    initialReading
  );

  useEffect(() => {
    let active = true;
    const fetchLatest = async () => {
      try {
        const res = await fetch("/api/overlay/obs", {
          headers: obsToken ? { "x-obs-token": obsToken } : undefined,
          cache: "no-store",
        });
        if (!res.ok) {
          return;
        }
        const json = await res.json();
        if (active && json.reading) {
          setReading(json.reading);
        }
      } catch {
        // Keep last valid BPM visible during transient network hiccups
      }
    };

    const timer = setInterval(() => void fetchLatest(), pollIntervalMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [obsToken, pollIntervalMs]);

  const beatDuration =
    reading && reading.bpm > 0
      ? Math.max(0.35, Math.min(2.0, 60 / reading.bpm)).toFixed(2)
      : "1.2";

  return (
    <div
      data-obs-overlay="true"
      className="inline-flex items-center gap-3.5 rounded-2xl border border-white/15 bg-slate-950/80 px-5 py-3.5 shadow-2xl backdrop-blur-md"
    >
      <Heart
        className="h-7 w-7 text-rose-500"
        fill="currentColor"
        style={{
          animation: `heartbeat ${beatDuration}s ease-in-out infinite`,
        }}
      />
      <div>
        <div className="flex items-baseline gap-1.5">
          <span className="tabular-nums text-4xl font-bold tracking-tight text-white">
            {reading ? reading.bpm : "--"}
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            BPM
          </span>
        </div>
        <p
          className="text-[11px] font-medium"
          style={{ color: reading?.zone.color ?? "#94a3b8" }}
        >
          {reading ? `${reading.zone.name} Zone` : "Pulse Standby"}
        </p>
      </div>
    </div>
  );
}
