import { NextResponse } from "next/server";
import { toPublicHealthResponse } from "@/lib/health-store";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { StoredHealthSnapshotRow } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();

    const { data: row, error } = await supabase
      .from("public_health_snapshot")
      .select("*")
      .eq("id", 1)
      .maybeSingle<StoredHealthSnapshotRow>();

    if (error) {
      return NextResponse.json(
        { error: "Unable to load health snapshot." },
        {
          status: 500,
          headers: {
            ...CORS_HEADERS,
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const payload = toPublicHealthResponse(row ?? null, new Date());

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        // Edge-cached for 3s with 7s stale-while-revalidate so thousands of visitors
        // stay well inside Vercel Hobby & Supabase Free limits while active 5s sync feels live.
        "Cache-Control": "public, s-maxage=3, stale-while-revalidate=7",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Health endpoint is not configured yet." },
      {
        status: 503,
        headers: {
          ...CORS_HEADERS,
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
