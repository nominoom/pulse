import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { verifySyncAuthorization } from "@/lib/crypto";
import { mergeHealthSnapshot, toPublicHealthResponse } from "@/lib/health-store";
import {
  broadcastPublicHealthSnapshot,
  HEALTH_SNAPSHOT_CACHE_TAG,
} from "@/lib/snapshot-cache";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { StoredHealthSnapshotRow } from "@/lib/types";
import { healthUpdateSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_REFRESH_MIN_GAP_MS = 60_000;

export async function POST(request: Request) {
  const auth = verifySyncAuthorization(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      {
        status: auth.status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  let rawJson: unknown;
  try {
    rawJson = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = healthUpdateSchema.safeParse(rawJson);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Validation failed.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 422, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const supabase = getSupabaseAdmin();

    const { data: existingRow, error: fetchError } = await supabase
      .from("public_health_snapshot")
      .select("*")
      .eq("id", 1)
      .maybeSingle<StoredHealthSnapshotRow>();

    if (fetchError) {
      return NextResponse.json(
        { ok: false, error: "Database read failed." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const now = new Date();
    const { nextRow, acceptedMetrics, rejectedOutdated, hasMeaningfulChange } =
      mergeHealthSnapshot(existingRow ?? null, parsed.data, now);

    const lastSyncedMs = existingRow?.synced_at ? Date.parse(existingRow.synced_at) : 0;
    const heartbeatDue =
      Number.isNaN(lastSyncedMs) || now.getTime() - lastSyncedMs >= HEARTBEAT_REFRESH_MIN_GAP_MS;
    const shouldWrite = hasMeaningfulChange || heartbeatDue;

    if (shouldWrite) {
      let { error: upsertError } = await supabase
        .from("public_health_snapshot")
        .upsert(nextRow, { onConflict: "id" });

      // Graceful backward compatibility if the watch_battery_* migration has not been run yet
      if (upsertError && upsertError.message?.includes("watch_battery")) {
        const {
          share_watch_battery: _swb,
          watch_battery_percent: _wbp,
          watch_battery_measured_at: _wbma,
          ...legacyRow
        } = nextRow;
        const retry = await supabase
          .from("public_health_snapshot")
          .upsert(legacyRow, { onConflict: "id" });
        upsertError = retry.error;
      }

      if (upsertError) {
        return NextResponse.json(
          { ok: false, error: "Database update failed." },
          { status: 500, headers: { "Cache-Control": "no-store" } }
        );
      }

      // Immediately purge cached GET /api/health/latest and push over Realtime Broadcast
      revalidateTag(HEALTH_SNAPSHOT_CACHE_TAG);
      if (hasMeaningfulChange) {
        await broadcastPublicHealthSnapshot(toPublicHealthResponse(nextRow, now));
      }
    }

    const effectiveSyncedAt = shouldWrite
      ? nextRow.synced_at
      : (existingRow?.synced_at ?? nextRow.synced_at);

    return NextResponse.json(
      {
        ok: true,
        sharingEnabled: nextRow.sharing_enabled,
        activeMode: nextRow.active_mode,
        acceptedMetrics,
        rejectedOutdated,
        deduplicated: !shouldWrite,
        measuredAt: nextRow.latest_measured_at,
        syncedAt: effectiveSyncedAt,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Server configuration error." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
