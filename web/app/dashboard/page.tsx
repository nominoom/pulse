import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { DashboardClient } from "@/components/DashboardClient";
import { getUtcDateString } from "@/lib/free-tier";
import type {
  LatestDeviceReading,
  MonitoringSession,
  RegisteredDevice,
  UserPreferences,
  UserProfile,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    redirect("/login?setup=required");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();

  const [
    { data: profileRow },
    { data: prefsRow },
    { data: devicesRows },
    { data: latestRow },
    { data: recentWaveformRows },
    { data: history24hRows },
    { data: sessionsRows },
  ] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("user_preferences")
      .select(
        "user_id, upload_interval_ms, high_freq_interval_ms, high_freq_until, retention_days, daily_request_limit, daily_request_count, daily_quota_date, low_hr_alert_bpm, high_hr_alert_bpm, obs_overlay_enabled, obs_token_prefix, baymax_enabled, baymax_token_prefix, last_compaction_at, last_csv_export_at, created_at, updated_at"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("registered_devices")
      .select(
        "id, user_id, device_name, device_model, token_prefix, status, monitoring_mode, battery_level, app_version, pending_buffer_count, daily_request_count, daily_quota_date, last_seen_at, revoked_at, created_at"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("latest_device_readings")
      .select("*")
      .eq("user_id", user.id)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("heart_rate_measurements")
      .select("bpm, recorded_at")
      .eq("user_id", user.id)
      .order("recorded_at", { ascending: false })
      .limit(60),
    supabase
      .from("heart_rate_measurements")
      .select("bpm, recorded_at")
      .eq("user_id", user.id)
      .gte("recorded_at", since24h)
      .order("recorded_at", { ascending: true })
      .limit(2000),
    supabase
      .from("monitoring_sessions")
      .select("*")
      .eq("user_id", user.id)
      .order("started_at", { ascending: false })
      .limit(10),
  ]);

  const nowIso = now.toISOString();
  const todayUtc = getUtcDateString(now);

  const profile: UserProfile = (profileRow as UserProfile | null) ?? {
    user_id: user.id,
    display_name: user.email?.split("@")[0] ?? "Pulse User",
    timezone: "UTC",
    resting_hr_baseline: null,
    max_hr_estimate: 190,
    privacy_acknowledged_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const preferences: UserPreferences = (prefsRow as UserPreferences | null) ?? {
    user_id: user.id,
    upload_interval_ms: 5000,
    high_freq_interval_ms: 1500,
    high_freq_until: null,
    retention_days: 7,
    daily_request_limit: 10000,
    daily_request_count: 0,
    daily_quota_date: todayUtc,
    low_hr_alert_bpm: 45,
    high_hr_alert_bpm: 175,
    obs_overlay_enabled: false,
    obs_token_prefix: null,
    baymax_enabled: false,
    baymax_token_prefix: null,
    last_compaction_at: null,
    last_csv_export_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const initialWaveform = [...(recentWaveformRows ?? [])]
    .reverse()
    .map((r) => ({
      recordedAt: r.recorded_at as string,
      bpm: r.bpm as number,
      timeLabel: new Date(r.recorded_at as string).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    }));

  const raw24 = history24hRows ?? [];
  const stride = Math.max(1, Math.ceil(raw24.length / 320));
  const initialHistory24h = raw24
    .filter((_, idx) => idx % stride === 0 || idx === raw24.length - 1)
    .map((r) => ({
      timestamp: r.recorded_at as string,
      avgBpm: r.bpm as number,
      minBpm: r.bpm as number,
      maxBpm: r.bpm as number,
    }));

  return (
    <DashboardClient
      userId={user.id}
      userEmail={user.email ?? "Authenticated User"}
      profile={profile}
      preferences={preferences}
      devices={(devicesRows ?? []) as RegisteredDevice[]}
      initialLatestReading={(latestRow as LatestDeviceReading | null) ?? null}
      initialWaveform={initialWaveform}
      initialHistory24h={initialHistory24h}
      sessions={(sessionsRows ?? []) as MonitoringSession[]}
    />
  );
}
