import { createClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase Service Role client.
 *
 * SECURITY:
 * - Never import this module into Client Components.
 * - Throws immediately if executed in a browser environment.
 * - Used exclusively by Vercel serverless API routes for hashed device-token
 *   authentication, single-use pairing claims, and retention compaction.
 */
export function createServiceRoleClient() {
  if (typeof window !== "undefined") {
    throw new Error(
      "SECURITY VIOLATION: Service-role Supabase client cannot be instantiated in browser code."
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Server configuration incomplete: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
