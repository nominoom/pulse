import { unstable_cache } from "next/cache";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { PublicHealthLatestResponse, StoredHealthSnapshotRow } from "@/lib/types";

export const HEALTH_SNAPSHOT_CACHE_TAG = "health-snapshot";
export const REALTIME_BROADCAST_CHANNEL = "pulse-live";
export const REALTIME_BROADCAST_EVENT = "snapshot";

async function fetchSnapshotRowFromDb(): Promise<StoredHealthSnapshotRow | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("public_health_snapshot")
    .select("*")
    .eq("id", 1)
    .maybeSingle<StoredHealthSnapshotRow>();

  if (error) {
    throw new Error(`Database read failed: ${error.message}`);
  }
  return data ?? null;
}

/**
 * Cached reader backed by Next.js / Vercel Data Cache.
 * Purged immediately via `revalidateTag(HEALTH_SNAPSHOT_CACHE_TAG)` whenever
 * `POST /api/health/update` stores new data, preventing repeated visitor polls
 * from hitting Supabase directly.
 */
export const getCachedHealthSnapshotRow = unstable_cache(
  fetchSnapshotRowFromDb,
  ["public-health-snapshot-row"],
  {
    tags: [HEALTH_SNAPSHOT_CACHE_TAG],
    revalidate: 15,
  }
);

/**
 * Publishes the already-sanitized public snapshot to Supabase Realtime Broadcast
 * over HTTP (`service_role` never leaves the server; subscribers only see public JSON).
 */
export async function broadcastPublicHealthSnapshot(
  payload: PublicHealthLatestResponse
): Promise<void> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)
    ?.trim()
    ?.replace(/\/+$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) return;

  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: REALTIME_BROADCAST_CHANNEL,
            event: REALTIME_BROADCAST_EVENT,
            payload,
          },
        ],
      }),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // Non-fatal: HTTP polling + Data Cache invalidation still deliver updates reliably.
  }
}

