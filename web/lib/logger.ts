/**
 * Privacy-preserving structured logger.
 *
 * Per Section 09 (Privacy):
 * Never include heart rate values (BPM, readings, measurements) or
 * device/integration credentials in application logs.
 */

const SENSITIVE_KEY_PATTERN =
  /^(bpm|min_?bpm|max_?bpm|avg_?bpm|heart_?rate|readings?|measurements?|samples?|token|device_?token|obs_?token|baymax_?token|token_?hash|code|pairing_?code|authorization|cookie|password|secret|service_?role)/i;

export function sanitizeLogMetadata(input: unknown, depth = 0): unknown {
  if (depth > 4) {
    return "[TRUNCATED]";
  }
  if (input === null || input === undefined) {
    return input;
  }
  if (typeof input === "number" || typeof input === "boolean") {
    return input;
  }
  if (typeof input === "string") {
    // Redact bearer tokens or Pulse secret token prefixes if accidentally passed in strings
    return input
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      .replace(/pls_(dev|obs|bmx)_[A-Za-z0-9]+/g, "pls_$1_[REDACTED]");
  }
  if (Array.isArray(input)) {
    return `[Array(${input.length})]`;
  }
  if (input instanceof Error) {
    return {
      name: input.name,
      message: sanitizeLogMetadata(input.message, depth + 1),
    };
  }
  if (typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeLogMetadata(value, depth + 1);
      }
    }
    return out;
  }
  return "[UNSERIALIZABLE]";
}

type LogLevel = "info" | "warn" | "error";

function emit(level: LogLevel, event: string, meta?: Record<string, unknown>) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? { meta: sanitizeLogMetadata(meta) } : {}),
  };
  const serialized = JSON.stringify(payload);
  if (level === "error") {
    console.error(serialized);
  } else if (level === "warn") {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export const logger = {
  info: (event: string, meta?: Record<string, unknown>) => emit("info", event, meta),
  warn: (event: string, meta?: Record<string, unknown>) => emit("warn", event, meta),
  error: (event: string, meta?: Record<string, unknown>) => emit("error", event, meta),
};
