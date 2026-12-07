import { NextResponse } from "next/server";
import { computePublicPayloadEtag, toPublicHealthResponse } from "@/lib/health-store";
import { getCachedHealthSnapshotRow } from "@/lib/snapshot-cache";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
  "Access-Control-Expose-Headers": "ETag",
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET(request: Request) {
  try {
    // Verify server env configuration upfront so unconfigured deploys return 503
    getSupabaseAdmin();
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

  try {
    const row = await getCachedHealthSnapshotRow();
    const payload = toPublicHealthResponse(row, new Date());
    const etag = computePublicPayloadEtag(payload);

    //Tight 1s CDN edge cache: Data Cache (`unstable_cache` + `revalidateTag`) already shields Supabase.
    const cacheHeaders = {
      ...CORS_HEADERS,
      ETag: etag,
      "Cache-Control": "public, max-age=0, s-maxage=1, stale-while-revalidate=2",
    };

    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: cacheHeaders,
      });
    }

    return NextResponse.json(payload, {
      status: 200,
      headers: cacheHeaders,
    });
  } catch {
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
}
