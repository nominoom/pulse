import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { generateOpaqueToken, hashPairingCode } from "@/lib/crypto";
import { claimPairingCodeSchema } from "@/lib/validation";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = claimPairingCodeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid pairing request" },
        { status: 400 }
      );
    }

    const codeHash = hashPairingCode(parsed.data.code);
    const nowIso = new Date().toISOString();
    const admin = createServiceRoleClient();

    // Atomically mark single-use pairing code as used ONLY if unused and unexpired
    const { data: claimedCode, error: claimError } = await admin
      .from("device_pairing_codes")
      .update({ used_at: nowIso })
      .eq("code_hash", codeHash)
      .is("used_at", null)
      .gt("expires_at", nowIso)
      .select("id, user_id, requested_device_name")
      .maybeSingle();

    if (claimError || !claimedCode) {
      logger.warn("pairing_code_claim_rejected");
      return NextResponse.json(
        { error: "Invalid, expired, or already-used pairing code" },
        { status: 401 }
      );
    }

    const { rawToken, tokenHash, tokenPrefix } = generateOpaqueToken("dev");
    const deviceName =
      parsed.data.deviceName?.trim() ||
      claimedCode.requested_device_name ||
      "Google Pixel Watch";

    const { data: createdDevice, error: deviceError } = await admin
      .from("registered_devices")
      .insert({
        user_id: claimedCode.user_id,
        device_name: deviceName,
        device_model: parsed.data.deviceModel,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        status: "active",
        monitoring_mode: "active",
        app_version: parsed.data.appVersion ?? null,
        last_seen_at: nowIso,
      })
      .select("id, device_name, device_model")
      .single();

    if (deviceError || !createdDevice) {
      logger.error("device_registration_failed", { userId: claimedCode.user_id });
      return NextResponse.json(
        { error: "Failed to register paired device" },
        { status: 500 }
      );
    }

    await admin
      .from("device_pairing_codes")
      .update({ claimed_device_id: createdDevice.id })
      .eq("id", claimedCode.id);

    const { data: prefs } = await admin
      .from("user_preferences")
      .select("upload_interval_ms, high_freq_interval_ms")
      .eq("user_id", claimedCode.user_id)
      .maybeSingle();

    logger.info("device_paired_successfully", {
      userId: claimedCode.user_id,
      deviceId: createdDevice.id,
    });

    return NextResponse.json({
      deviceId: createdDevice.id,
      deviceName: createdDevice.device_name,
      deviceModel: createdDevice.device_model,
      deviceToken: rawToken, // Returned once over HTTPS; only SHA-256 hash is stored
      syncConfig: {
        uploadIntervalMs: prefs?.upload_interval_ms ?? 5000,
        highFreqIntervalMs: prefs?.high_freq_interval_ms ?? 1500,
      },
    });
  } catch (err) {
    logger.error("pairing_claim_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
