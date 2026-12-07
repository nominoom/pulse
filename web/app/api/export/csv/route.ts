import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { buildCsvDocument } from "@/lib/free-tier";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const dataset = searchParams.get("dataset") ?? "raw";
    const daysParam = Number(searchParams.get("days") ?? "7");
    const lookbackDays = Number.isFinite(daysParam)
      ? Math.min(Math.max(daysParam, 1), 365)
      : 7;

    const cutoffIso = new Date(
      Date.now() - lookbackDays * 24 * 3600 * 1000
    ).toISOString();

    let csvBody = "";
    let filename = "";

    if (dataset === "aggregated") {
      const { data, error } = await supabase
        .from("aggregated_heart_rate_stats")
        .select("bucket_start, device_id, min_bpm, max_bpm, avg_bpm, sample_count")
        .eq("user_id", user.id)
        .gte("bucket_start", cutoffIso)
        .order("bucket_start", { ascending: true })
        .limit(50000);

      if (error) {
        return NextResponse.json({ error: "Export query failed" }, { status: 500 });
      }

      csvBody = buildCsvDocument(
        [
          "bucket_start_utc",
          "device_id",
          "min_bpm",
          "max_bpm",
          "avg_bpm",
          "sample_count",
        ],
        (data ?? []).map((r) => [
          r.bucket_start,
          r.device_id,
          r.min_bpm,
          r.max_bpm,
          r.avg_bpm,
          r.sample_count,
        ])
      );
      filename = `pulse-aggregated-1m-${lookbackDays}d.csv`;
    } else if (dataset === "sessions") {
      const { data, error } = await supabase
        .from("monitoring_sessions")
        .select(
          "id, device_id, mode, label, started_at, ended_at, min_bpm, max_bpm, avg_bpm, sample_count"
        )
        .eq("user_id", user.id)
        .gte("started_at", cutoffIso)
        .order("started_at", { ascending: false })
        .limit(5000);

      if (error) {
        return NextResponse.json({ error: "Export query failed" }, { status: 500 });
      }

      csvBody = buildCsvDocument(
        [
          "session_id",
          "device_id",
          "mode",
          "label",
          "started_at_utc",
          "ended_at_utc",
          "min_bpm",
          "max_bpm",
          "avg_bpm",
          "sample_count",
        ],
        (data ?? []).map((s) => [
          s.id,
          s.device_id,
          s.mode,
          s.label,
          s.started_at,
          s.ended_at,
          s.min_bpm,
          s.max_bpm,
          s.avg_bpm,
          s.sample_count,
        ])
      );
      filename = `pulse-sessions-${lookbackDays}d.csv`;
    } else {
      const { data, error } = await supabase
        .from("heart_rate_measurements")
        .select(
          "recorded_at, bpm, accuracy, monitoring_mode, device_id, session_id"
        )
        .eq("user_id", user.id)
        .gte("recorded_at", cutoffIso)
        .order("recorded_at", { ascending: true })
        .limit(100000);

      if (error) {
        return NextResponse.json({ error: "Export query failed" }, { status: 500 });
      }

      csvBody = buildCsvDocument(
        [
          "recorded_at_utc",
          "bpm",
          "accuracy",
          "monitoring_mode",
          "device_id",
          "session_id",
        ],
        (data ?? []).map((m) => [
          m.recorded_at,
          m.bpm,
          m.accuracy,
          m.monitoring_mode,
          m.device_id,
          m.session_id,
        ])
      );
      filename = `pulse-raw-measurements-${lookbackDays}d.csv`;
    }

    await supabase
      .from("user_preferences")
      .update({ last_csv_export_at: new Date().toISOString() })
      .eq("user_id", user.id);

    logger.info("csv_exported", {
      userId: user.id,
      dataset,
      lookbackDays,
    });

    return new NextResponse(csvBody, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (err) {
    logger.error("csv_export_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
