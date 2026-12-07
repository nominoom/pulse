import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("registered_devices")
      .update({
        status: "revoked",
        revoked_at: nowIso,
        monitoring_mode: "paused",
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id, status, revoked_at")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: "Device not found or access denied" },
        { status: 404 }
      );
    }

    logger.info("device_revoked", { userId: user.id, deviceId: id });
    return NextResponse.json({ device: data });
  } catch (err) {
    logger.error("device_revoke_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
