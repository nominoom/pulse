import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { generatePairingCode } from "@/lib/crypto";
import { createPairingCodeSchema } from "@/lib/validation";
import { logger } from "@/lib/logger";

const PAIRING_TTL_SECONDS = 10 * 60; // 10 minutes

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = createPairingCodeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const { rawCode, formattedCode, codeHash, codeHint } = generatePairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_TTL_SECONDS * 1000).toISOString();

    const { error } = await supabase.from("device_pairing_codes").insert({
      user_id: user.id,
      code_hash: codeHash,
      code_hint: codeHint,
      requested_device_name: parsed.data.deviceName,
      expires_at: expiresAt,
    });

    if (error) {
      logger.error("pairing_code_create_failed", { userId: user.id });
      return NextResponse.json(
        { error: "Unable to create pairing code" },
        { status: 500 }
      );
    }

    logger.info("pairing_code_created", {
      userId: user.id,
      expiresAt,
    });

    return NextResponse.json({
      code: rawCode,
      formattedCode,
      expiresAt,
      expiresInSeconds: PAIRING_TTL_SECONDS,
    });
  } catch (err) {
    logger.error("pairing_code_create_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
