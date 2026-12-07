import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type HistoryRange = "1h" | "24h" | "7d" | "30d" | "90d";

const RANGE_MS: Record<HistoryRange, number> = {
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
};

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawRange = (searchParams.get("range") ?? "24h") as HistoryRange;
  const range: HistoryRange = rawRange in RANGE_MS ? rawRange : "24h";
  const sinceIso = new Date(Date.now() - RANGE_MS[range]).toISOString();

  // For 1h and 24h we query raw measurements (downsampled safely if dense);
  // for 7d/30d/90d we merge 1-minute aggregated stats with recent raw buckets.
  if (range === "1h" || range === "24h") {
    const { data, error } = await supabase
      .from("heart_rate_measurements")
      .select("recorded_at, bpm")
      .eq("user_id", user.id)
      .gte("recorded_at", sinceIso)
      .order("recorded_at", { ascending: true })
      .limit(2500);

    if (error) {
      return NextResponse.json({ error: "Failed to load history" }, { status: 500 });
    }

    const rows = data ?? [];
    const stride = Math.max(1, Math.ceil(rows.length / 360));
    const points = rows
      .filter((_, idx) => idx % stride === 0 || idx === rows.length - 1)
      .map((r) => ({
        timestamp: r.recorded_at,
        avgBpm: r.bpm,
        minBpm: r.bpm,
        maxBpm: r.bpm,
      }));

    return NextResponse.json({ range, source: "raw", points });
  }

  // Long-range: load 1-minute aggregated stats + recent uncompacted raw measurements
  const [{ data: aggRows }, { data: rawRows }] = await Promise.all([
    supabase
      .from("aggregated_heart_rate_stats")
      .select("bucket_start, min_bpm, max_bpm, avg_bpm")
      .eq("user_id", user.id)
      .gte("bucket_start", sinceIso)
      .order("bucket_start", { ascending: true })
      .limit(10000),
    supabase
      .from("heart_rate_measurements")
      .select("recorded_at, bpm")
      .eq("user_id", user.id)
      .gte("recorded_at", sinceIso)
      .order("recorded_at", { ascending: true })
      .limit(5000),
  ]);

  const bucketMap = new Map<
    string,
    { minBpm: number; maxBpm: number; sum: number; count: number }
  >();

  for (const a of aggRows ?? []) {
    const key = new Date(a.bucket_start).toISOString().slice(0, 16) + ":00.000Z";
    bucketMap.set(key, {
      minBpm: a.min_bpm,
      maxBpm: a.max_bpm,
      sum: Number(a.avg_bpm),
      count: 1,
    });
  }

  for (const r of rawRows ?? []) {
    const key = new Date(r.recorded_at).toISOString().slice(0, 16) + ":00.000Z";
    const existing = bucketMap.get(key);
    if (!existing) {
      bucketMap.set(key, {
        minBpm: r.bpm,
        maxBpm: r.bpm,
        sum: r.bpm,
        count: 1,
      });
    } else {
      existing.minBpm = Math.min(existing.minBpm, r.bpm);
      existing.maxBpm = Math.max(existing.maxBpm, r.bpm);
      existing.sum += r.bpm;
      existing.count += 1;
    }
  }

  const sortedKeys = Array.from(bucketMap.keys()).sort();
  const stride = Math.max(1, Math.ceil(sortedKeys.length / 400));
  const points = sortedKeys
    .filter((_, idx) => idx % stride === 0 || idx === sortedKeys.length - 1)
    .map((ts) => {
      const b = bucketMap.get(ts)!;
      return {
        timestamp: ts,
        avgBpm: Math.round((b.sum / b.count) * 10) / 10,
        minBpm: b.minBpm,
        maxBpm: b.maxBpm,
      };
    });

  return NextResponse.json({ range, source: "hybrid_1m", points });
}
