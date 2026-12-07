import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Verifies `Authorization: Bearer <token>` against `PULSE_SYNC_SECRET`
 * using constant-time SHA-256 digest comparison (prevents timing & length leaks).
 */
export function verifySyncAuthorization(
  authorizationHeader: string | null,
  expectedSecret = process.env.PULSE_SYNC_SECRET
): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const configured = expectedSecret?.trim();
  if (!configured || configured.length < 16) {
    return {
      ok: false,
      status: 503,
      error: "Server sync secret is not configured.",
    };
  }

  if (!authorizationHeader) {
    return {
      ok: false,
      status: 401,
      error: "Missing Authorization bearer token.",
    };
  }

  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return {
      ok: false,
      status: 401,
      error: "Malformed Authorization header.",
    };
  }

  const providedDigest = createHash("sha256").update(match[1].trim(), "utf8").digest();
  const expectedDigest = createHash("sha256").update(configured, "utf8").digest();

  if (!timingSafeEqual(providedDigest, expectedDigest)) {
    return {
      ok: false,
      status: 401,
      error: "Invalid authentication token.",
    };
  }

  return { ok: true };
}
