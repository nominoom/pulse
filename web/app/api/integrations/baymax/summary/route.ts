import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { hashSecretToken } from "@/lib/crypto";
import { computeHeartRateZone } from "@/lib/free-tier";
import type { BaymaxTelemetrySummary, SensorAccuracy } from "@/lib/types";

function extractBaymaxBearer(authHeader: string | null): string | null {
  if (!authHeader) {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(pls_bmx_[A-Za-z0-9]+)$/i);
  return match ? match[1] : null;
}

export async function GET(request: Request) {
  const baymaxToken = extractBaymaxBearer(request.headers.get("authorization"));
  const admin = baymaxToken ? createServiceRoleClient() : null;

  let userId: string | null = null;
  let lowAlert = 45;
  let highAlert = 175;

  if (baymaxToken && admin) {
    const tokenHash = hashSecretToken(baymaxToken);
    const { data: prefs } = await admin
      .from("user_preferences")
      .select("user_id, baymax_enabled, low_hr_alert_bpm, high_hr_alert_bpm")
      .eq("baymax_token_hash", tokenHash)
      .eq("baymax_enabled", true)
      .maybeSingle();

    if (!prefs) {
      return NextResponse.json(
        { error: "Invalid or disabled Baymax integration token" },
        { status: 401 }
      );
    }

    userId = prefs.user_id;
    lowAlert = prefs.low_hr_alert_bpm;
    highAlert = prefs.high_hr_alert_bpm;
  } else {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Baymax integration token or user session required" },
        { status: 401 }
      );
    }
    userId = user.id;
  }

  const db = admin ?? (await createServerSupabaseClient());
  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();

  const [
    { data: profile },
    { data: prefs },
    { data: latest },
    { data: recentMeasurements },
    { data: activeDevice },
  ] = await Promise.all([
    db
      .from("user_profiles")
      .select("max_hr_estimate")
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("user_preferences")
      .select("low_hr_alert_bpm, high_hr_alert_bpm")
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("latest_device_readings")
      .select("*")
      .eq("user_id", userId)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("heart_rate_measurements")
      .select("bpm, recorded_at")
      .eq("user_id", userId)
      .gte("recorded_at", fifteenMinsAgo)
      .order("recorded_at", { ascending: true })
      .limit(500),
    db
      .from("registered_devices")
      .select("device_name, battery_level, pending_buffer_count")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  lowAlert = prefs?.low_hr_alert_bpm ?? lowAlert;
  highAlert = prefs?.high_hr_alert_bpm ?? highAlert;
  const maxHr = profile?.max_hr_estimate ?? null;

  const nowMs = Date.now();
  const ageSeconds = latest
    ? Math.max(0, Math.round((nowMs - Date.parse(latest.recorded_at)) / 1000))
    : null;

  const status: BaymaxTelemetrySummary["status"] =
    ageSeconds === null
      ? "offline"
      : ageSeconds <= 30
        ? "online"
        : ageSeconds <= 300
          ? "stale"
          : "offline";

  const samples = (recentMeasurements ?? []).map((m) => m.bpm as number);
  const sampleCount = samples.length;
  const minBpm = sampleCount > 0 ? Math.min(...samples) : null;
  const maxBpm = sampleCount > 0 ? Math.max(...samples) : null;
  const avgBpm =
    sampleCount > 0
      ? Math.round(
          (samples.reduce((acc, v) => acc + v, 0) / sampleCount) * 10
        ) / 10
      : null;

  let trendDeltaBpm: number | null = null;
  if (sampleCount >= 4) {
    const mid = Math.floor(sampleCount / 2);
    const firstHalfAvg =
      samples.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
    const secondHalfAvg =
      samples.slice(mid).reduce((a, b) => a + b, 0) / (sampleCount - mid);
    trendDeltaBpm = Math.round((secondHalfAvg - firstHalfAvg) * 10) / 10;
  }

  const zone = latest
    ? computeHeartRateZone(latest.bpm, maxHr, lowAlert, highAlert)
    : null;

  const summary: BaymaxTelemetrySummary = {
    schemaVersion: "pulse.baymax.v1",
    generatedAt: new Date(nowMs).toISOString(),
    status,
    currentReading:
      latest && zone && ageSeconds !== null
        ? {
            bpm: latest.bpm,
            zone: zone.name,
            accuracy: latest.accuracy as SensorAccuracy,
            monitoringMode: latest.monitoring_mode,
            recordedAt: latest.recorded_at,
            ageSeconds,
          }
        : null,
    recentWindow15m: {
      sampleCount,
      minBpm,
      maxBpm,
      avgBpm,
      trendDeltaBpm,
    },
    alerts: {
      highHeartRate: latest ? latest.bpm >= highAlert : false,
      lowHeartRate: latest ? latest.bpm <= lowAlert : false,
      thresholds: {
        lowBpm: lowAlert,
        highBpm: highAlert,
      },
    },
    device: {
      name: activeDevice?.device_name ?? null,
      batteryLevel: latest?.battery_level ?? activeDevice?.battery_level ?? null,
      pendingBufferCount:
        latest?.pending_buffer_count ??
        activeDevice?.pending_buffer_count ??
        0,
    },
  };

  return NextResponse.json(summary);
}
