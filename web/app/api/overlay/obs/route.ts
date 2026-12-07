import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { hashSecretToken } from "@/lib/crypto";
import { computeHeartRateZone } from "@/lib/free-tier";

export async function GET(request: NextRequest) {
  const tokenHeader = request.headers.get("x-obs-token");
  const { searchParams } = new URL(request.url);
  const rawToken = tokenHeader ?? searchParams.get("token");

  let targetUserId: string | null = null;
  let lowAlert = 45;
  let highAlert = 175;
  let maxHr: number | null = null;

  if (rawToken && rawToken.startsWith("pls_obs_")) {
    const tokenHash = hashSecretToken(rawToken);
    const admin = createServiceRoleClient();

    const { data: prefs } = await admin
      .from("user_preferences")
      .select("user_id, obs_overlay_enabled, low_hr_alert_bpm, high_hr_alert_bpm")
      .eq("obs_token_hash", tokenHash)
      .eq("obs_overlay_enabled", true)
      .maybeSingle();

    if (!prefs) {
      return NextResponse.json(
        { error: "Invalid or disabled OBS overlay token" },
        { status: 401 }
      );
    }

    targetUserId = prefs.user_id;
    lowAlert = prefs.low_hr_alert_bpm;
    highAlert = prefs.high_hr_alert_bpm;

    const [{ data: profile }, { data: latest }] = await Promise.all([
      admin
        .from("user_profiles")
        .select("max_hr_estimate")
        .eq("user_id", targetUserId)
        .maybeSingle(),
      admin
        .from("latest_device_readings")
        .select("bpm, accuracy, monitoring_mode, battery_level, recorded_at")
        .eq("user_id", targetUserId)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    maxHr = profile?.max_hr_estimate ?? null;

    if (!latest) {
      return NextResponse.json({ reading: null });
    }

    const zone = computeHeartRateZone(latest.bpm, maxHr, lowAlert, highAlert);
    return NextResponse.json({
      reading: {
        bpm: latest.bpm,
        accuracy: latest.accuracy,
        monitoringMode: latest.monitoring_mode,
        batteryLevel: latest.battery_level,
        recordedAt: latest.recorded_at,
        zone,
      },
    });
  }

  // Fallback: authenticated user session cookie
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication or OBS token required" },
      { status: 401 }
    );
  }

  const [{ data: prefs }, { data: profile }, { data: latest }] = await Promise.all([
    supabase
      .from("user_preferences")
      .select("low_hr_alert_bpm, high_hr_alert_bpm")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("user_profiles")
      .select("max_hr_estimate")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("latest_device_readings")
      .select("bpm, accuracy, monitoring_mode, battery_level, recorded_at")
      .eq("user_id", user.id)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!latest) {
    return NextResponse.json({ reading: null });
  }

  const zone = computeHeartRateZone(
    latest.bpm,
    profile?.max_hr_estimate ?? null,
    prefs?.low_hr_alert_bpm ?? 45,
    prefs?.high_hr_alert_bpm ?? 175
  );

  return NextResponse.json({
    reading: {
      bpm: latest.bpm,
      accuracy: latest.accuracy,
      monitoringMode: latest.monitoring_mode,
      batteryLevel: latest.battery_level,
      recordedAt: latest.recorded_at,
      zone,
    },
  });
}
