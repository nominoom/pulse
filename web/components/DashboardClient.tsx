"use client";

import { useRouter } from "next/navigation";
import { Activity, LogOut } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  useLatestHeartRateRealtime,
  type LiveWaveformPoint,
} from "@/hooks/useLatestHeartRateRealtime";
import { LiveHeartRateCard } from "@/components/LiveHeartRateCard";
import {
  HistoricalAnalyticsCard,
  type HistoricalChartPoint,
} from "@/components/HistoricalAnalyticsCard";
import { DeviceManagerCard } from "@/components/DeviceManagerCard";
import { FreeTierAndSettingsCard } from "@/components/FreeTierAndSettingsCard";
import type {
  LatestDeviceReading,
  MonitoringSession,
  RegisteredDevice,
  UserPreferences,
  UserProfile,
} from "@/lib/types";

interface DashboardClientProps {
  userId: string;
  userEmail: string;
  profile: UserProfile;
  preferences: UserPreferences;
  devices: RegisteredDevice[];
  initialLatestReading: LatestDeviceReading | null;
  initialWaveform: LiveWaveformPoint[];
  initialHistory24h: HistoricalChartPoint[];
  sessions: MonitoringSession[];
}

export function DashboardClient({
  userId,
  userEmail,
  profile,
  preferences,
  devices,
  initialLatestReading,
  initialWaveform,
  initialHistory24h,
  sessions,
}: DashboardClientProps) {
  const router = useRouter();
  const { latestReading, waveform, realtimeStatus, resumeRealtime } =
    useLatestHeartRateRealtime({
      userId,
      initialReading: initialLatestReading,
      initialWaveform,
    });

  async function handleSignOut() {
    const supabase = createBrowserSupabaseClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-pulse-bg">
      <header className="sticky top-0 z-30 border-b border-pulse-border bg-pulse-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-white">
                Pulse
              </span>
              <span className="ml-2 hidden rounded-md border border-pulse-border bg-pulse-surface px-2 py-0.5 text-[11px] text-slate-400 sm:inline-block">
                Cloud • $0 Free Tier
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">
              {userEmail}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-surface px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <LiveHeartRateCard
          reading={latestReading}
          waveform={waveform}
          realtimeStatus={realtimeStatus}
          onResumeRealtime={resumeRealtime}
          maxHrEstimate={profile.max_hr_estimate}
          lowAlertBpm={preferences.low_hr_alert_bpm}
          highAlertBpm={preferences.high_hr_alert_bpm}
        />

        <HistoricalAnalyticsCard
          initialPoints={initialHistory24h}
          sessions={sessions}
          retentionDays={preferences.retention_days}
          lastCsvExportAt={preferences.last_csv_export_at}
          restingHrBaseline={profile.resting_hr_baseline}
        />

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <DeviceManagerCard initialDevices={devices} />
          </div>
          <div className="lg:col-span-7">
            <FreeTierAndSettingsCard
              initialProfile={profile}
              initialPreferences={preferences}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
