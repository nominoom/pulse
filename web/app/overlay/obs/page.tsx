import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { hashSecretToken } from "@/lib/crypto";
import { computeHeartRateZone } from "@/lib/free-tier";
import { ObsOverlayClient } from "@/components/ObsOverlayClient";

export const dynamic = "force-dynamic";

export default async function ObsOverlayPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const rawToken = params.token ?? null;

  let userId: string | null = null;
  let lowAlert = 45;
  let highAlert = 175;
  let uploadIntervalMs = 5000;

  if (rawToken && rawToken.startsWith("pls_obs_")) {
    const admin = createServiceRoleClient();
    const tokenHash = hashSecretToken(rawToken);
    const { data: prefs } = await admin
      .from("user_preferences")
      .select(
        "user_id, obs_overlay_enabled, low_hr_alert_bpm, high_hr_alert_bpm, upload_interval_ms"
      )
      .eq("obs_token_hash", tokenHash)
      .eq("obs_overlay_enabled", true)
      .maybeSingle();

    if (prefs) {
      userId = prefs.user_id;
      lowAlert = prefs.low_hr_alert_bpm;
      highAlert = prefs.high_hr_alert_bpm;
      uploadIntervalMs = Math.max(5000, prefs.upload_interval_ms);

      const [{ data: profile }, { data: latest }] = await Promise.all([
        admin
          .from("user_profiles")
          .select("max_hr_estimate")
          .eq("user_id", userId)
          .maybeSingle(),
        admin
          .from("latest_device_readings")
          .select("bpm, accuracy, monitoring_mode, recorded_at")
          .eq("user_id", userId)
          .order("recorded_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const snapshot = latest
        ? {
            bpm: latest.bpm,
            accuracy: latest.accuracy,
            monitoringMode: latest.monitoring_mode,
            recordedAt: latest.recorded_at,
            zone: computeHeartRateZone(
              latest.bpm,
              profile?.max_hr_estimate ?? null,
              lowAlert,
              highAlert
            ),
          }
        : null;

      return (
        <main className="p-4">
          <ObsOverlayClient
            initialReading={snapshot}
            obsToken={rawToken}
            pollIntervalMs={uploadIntervalMs}
          />
        </main>
      );
    }
  }

  // Fallback: check authenticated user cookie session
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const [{ data: profile }, { data: prefs }, { data: latest }] =
        await Promise.all([
          supabase
            .from("user_profiles")
            .select("max_hr_estimate")
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("user_preferences")
            .select("low_hr_alert_bpm, high_hr_alert_bpm, upload_interval_ms")
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("latest_device_readings")
            .select("bpm, accuracy, monitoring_mode, recorded_at")
            .eq("user_id", user.id)
            .order("recorded_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

      const snapshot = latest
        ? {
            bpm: latest.bpm,
            accuracy: latest.accuracy,
            monitoringMode: latest.monitoring_mode,
            recordedAt: latest.recorded_at,
            zone: computeHeartRateZone(
              latest.bpm,
              profile?.max_hr_estimate ?? null,
              prefs?.low_hr_alert_bpm ?? 45,
              prefs?.high_hr_alert_bpm ?? 175
            ),
          }
        : null;

      return (
        <main className="p-4">
          <ObsOverlayClient
            initialReading={snapshot}
            obsToken={null}
            pollIntervalMs={Math.max(5000, prefs?.upload_interval_ms ?? 5000)}
          />
        </main>
      );
    }
  }

  return (
    <main className="p-4">
      <div
        data-obs-overlay="true"
        className="inline-flex rounded-xl border border-rose-500/40 bg-slate-950/90 px-4 py-2.5 text-xs text-rose-200"
      >
        OBS Overlay Unauthorized — Provide a valid OBS token from Dashboard
        Settings.
      </div>
    </main>
  );
}
