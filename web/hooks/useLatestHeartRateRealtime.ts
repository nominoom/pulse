"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { LatestDeviceReading } from "@/lib/types";

export type RealtimeStatus =
  | "connecting"
  | "connected"
  | "suspended_background"
  | "suspended_idle"
  | "disconnected"
  | "error";

export interface LiveWaveformPoint {
  timeLabel: string;
  recordedAt: string;
  bpm: number;
}

interface UseLatestHeartRateRealtimeOptions {
  userId: string;
  initialReading: LatestDeviceReading | null;
  initialWaveform?: LiveWaveformPoint[];
  /** Automatically suspend Realtime channel after inactivity (default 15 mins) */
  idleSuspendMs?: number;
  /** Disable automatic background suspension (used only for active OBS browser source) */
  keepAliveInBackground?: boolean;
}

/**
 * Free-tier optimized Supabase Realtime hook.
 *
 * - Subscribes EXCLUSIVELY to `public.latest_device_readings` filtered by `user_id`.
 * - Suspends the WebSocket subscription whenever the browser tab is hidden
 *   or idle, preventing background connection/message consumption.
 * - Restores the latest reading snapshot and resumes Realtime upon user return.
 */
export function useLatestHeartRateRealtime({
  userId,
  initialReading,
  initialWaveform = [],
  idleSuspendMs = 15 * 60 * 1000,
  keepAliveInBackground = false,
}: UseLatestHeartRateRealtimeOptions) {
  const [latestReading, setLatestReading] = useState<LatestDeviceReading | null>(
    initialReading
  );
  const [waveform, setWaveform] = useState<LiveWaveformPoint[]>(initialWaveform);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeStatus>("connecting");

  const channelRef = useRef<RealtimeChannel | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const appendWaveformPoint = useCallback((reading: LatestDeviceReading) => {
    const dt = new Date(reading.recorded_at);
    const timeLabel = dt.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    setWaveform((prev) => {
      if (
        prev.length > 0 &&
        prev[prev.length - 1].recordedAt === reading.recorded_at
      ) {
        return prev;
      }
      const next = [
        ...prev,
        {
          timeLabel,
          recordedAt: reading.recorded_at,
          bpm: reading.bpm,
        },
      ];
      return next.slice(-60);
    });
  }, []);

  const teardownChannel = useCallback((nextStatus: RealtimeStatus) => {
    if (channelRef.current) {
      const supabase = createBrowserSupabaseClient();
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    setRealtimeStatus(nextStatus);
  }, []);

  const refreshLatestSnapshot = useCallback(async () => {
    try {
      const supabase = createBrowserSupabaseClient();
      const { data } = await supabase
        .from("latest_device_readings")
        .select("*")
        .eq("user_id", userId)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        const typed = data as LatestDeviceReading;
        setLatestReading(typed);
        appendWaveformPoint(typed);
      }
    } catch {
      // Non-fatal snapshot sync failure
    }
  }, [appendWaveformPoint, userId]);

  const subscribeChannel = useCallback(() => {
    if (channelRef.current) {
      return;
    }

    setRealtimeStatus("connecting");
    const supabase = createBrowserSupabaseClient();

    const channel = supabase
      .channel(`pulse-latest-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "latest_device_readings",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.new && "bpm" in payload.new) {
            const incoming = payload.new as LatestDeviceReading;
            setLatestReading((current) => {
              if (
                current &&
                new Date(incoming.recorded_at).getTime() <
                  new Date(current.recorded_at).getTime()
              ) {
                return current;
              }
              return incoming;
            });
            appendWaveformPoint(incoming);
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("connected");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("error");
        } else if (status === "CLOSED") {
          setRealtimeStatus((prev) =>
            prev.startsWith("suspended") ? prev : "disconnected"
          );
        }
      });

    channelRef.current = channel;
  }, [appendWaveformPoint, userId]);

  const resetIdleTimer = useCallback(() => {
    if (keepAliveInBackground) {
      return;
    }
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = setTimeout(() => {
      teardownChannel("suspended_idle");
    }, idleSuspendMs);

    if (!channelRef.current && document.visibilityState === "visible") {
      void refreshLatestSnapshot();
      subscribeChannel();
    }
  }, [
    idleSuspendMs,
    keepAliveInBackground,
    refreshLatestSnapshot,
    subscribeChannel,
    teardownChannel,
  ]);

  useEffect(() => {
    subscribeChannel();
    resetIdleTimer();

    if (keepAliveInBackground) {
      return () => {
        if (channelRef.current) {
          const supabase = createBrowserSupabaseClient();
          void supabase.removeChannel(channelRef.current);
          channelRef.current = null;
        }
      };
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        teardownChannel("suspended_background");
      } else {
        void refreshLatestSnapshot();
        subscribeChannel();
        resetIdleTimer();
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "focus",
    ];

    document.addEventListener("visibilitychange", handleVisibilityChange);
    for (const evt of activityEvents) {
      window.addEventListener(evt, resetIdleTimer, { passive: true });
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, resetIdleTimer);
      }
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      if (channelRef.current) {
        const supabase = createBrowserSupabaseClient();
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [
    keepAliveInBackground,
    refreshLatestSnapshot,
    resetIdleTimer,
    subscribeChannel,
    teardownChannel,
  ]);

  return {
    latestReading,
    waveform,
    realtimeStatus,
    resumeRealtime: () => {
      void refreshLatestSnapshot();
      subscribeChannel();
      resetIdleTimer();
    },
  };
}
