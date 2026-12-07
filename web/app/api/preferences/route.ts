import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { generateOpaqueToken } from "@/lib/crypto";
import { updatePreferencesSchema } from "@/lib/validation";
import { logger } from "@/lib/logger";

export async function PATCH(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = updatePreferencesSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const profileUpdate: Record<string, unknown> = {};
    const prefUpdate: Record<string, unknown> = {};

    if (input.displayName !== undefined) {
      profileUpdate.display_name = input.displayName;
    }
    if (input.restingHrBaseline !== undefined) {
      profileUpdate.resting_hr_baseline = input.restingHrBaseline;
    }
    if (input.maxHrEstimate !== undefined) {
      profileUpdate.max_hr_estimate = input.maxHrEstimate;
    }
    if (input.privacyAcknowledged) {
      profileUpdate.privacy_acknowledged_at = new Date().toISOString();
    }

    if (input.uploadIntervalMs !== undefined) {
      prefUpdate.upload_interval_ms = input.uploadIntervalMs;
    }
    if (input.highFreqIntervalMs !== undefined) {
      prefUpdate.high_freq_interval_ms = input.highFreqIntervalMs;
    }
    if (input.enableHighFreqMinutes !== undefined) {
      prefUpdate.high_freq_until =
        input.enableHighFreqMinutes > 0
          ? new Date(
              Date.now() + input.enableHighFreqMinutes * 60 * 1000
            ).toISOString()
          : null;
    }
    if (input.retentionDays !== undefined) {
      prefUpdate.retention_days = input.retentionDays;
    }
    if (input.dailyRequestLimit !== undefined) {
      prefUpdate.daily_request_limit = input.dailyRequestLimit;
    }
    if (input.lowHrAlertBpm !== undefined) {
      prefUpdate.low_hr_alert_bpm = input.lowHrAlertBpm;
    }
    if (input.highHrAlertBpm !== undefined) {
      prefUpdate.high_hr_alert_bpm = input.highHrAlertBpm;
    }
    if (input.obsOverlayEnabled !== undefined) {
      prefUpdate.obs_overlay_enabled = input.obsOverlayEnabled;
      if (!input.obsOverlayEnabled) {
        prefUpdate.obs_token_hash = null;
        prefUpdate.obs_token_prefix = null;
      }
    }
    if (input.baymaxEnabled !== undefined) {
      prefUpdate.baymax_enabled = input.baymaxEnabled;
      if (!input.baymaxEnabled) {
        prefUpdate.baymax_token_hash = null;
        prefUpdate.baymax_token_prefix = null;
      }
    }

    let generatedObsToken: string | null = null;
    if (input.rotateObsToken) {
      const tok = generateOpaqueToken("obs");
      generatedObsToken = tok.rawToken;
      prefUpdate.obs_overlay_enabled = true;
      prefUpdate.obs_token_hash = tok.tokenHash;
      prefUpdate.obs_token_prefix = tok.tokenPrefix;
    }

    let generatedBaymaxToken: string | null = null;
    if (input.rotateBaymaxToken) {
      const tok = generateOpaqueToken("bmx");
      generatedBaymaxToken = tok.rawToken;
      prefUpdate.baymax_enabled = true;
      prefUpdate.baymax_token_hash = tok.tokenHash;
      prefUpdate.baymax_token_prefix = tok.tokenPrefix;
    }

    if (Object.keys(profileUpdate).length > 0) {
      const { error } = await supabase
        .from("user_profiles")
        .upsert({ user_id: user.id, ...profileUpdate }, { onConflict: "user_id" });
      if (error) {
        logger.error("profile_update_failed", { userId: user.id });
        return NextResponse.json(
          { error: "Failed to update profile" },
          { status: 500 }
        );
      }
    }

    let updatedPreferences = null;
    if (Object.keys(prefUpdate).length > 0) {
      const { data, error } = await supabase
        .from("user_preferences")
        .upsert({ user_id: user.id, ...prefUpdate }, { onConflict: "user_id" })
        .select(
          "user_id, upload_interval_ms, high_freq_interval_ms, high_freq_until, retention_days, daily_request_limit, daily_request_count, daily_quota_date, low_hr_alert_bpm, high_hr_alert_bpm, obs_overlay_enabled, obs_token_prefix, baymax_enabled, baymax_token_prefix, last_compaction_at, last_csv_export_at, created_at, updated_at"
        )
        .single();

      if (error) {
        logger.error("preferences_update_failed", { userId: user.id });
        return NextResponse.json(
          { error: "Failed to update preferences" },
          { status: 500 }
        );
      }
      updatedPreferences = data;
    }

    logger.info("preferences_updated", { userId: user.id });

    return NextResponse.json({
      preferences: updatedPreferences,
      generatedObsToken,
      generatedBaymaxToken,
    });
  } catch (err) {
    logger.error("preferences_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
