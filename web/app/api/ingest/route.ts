import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { hashSecretToken } from "@/lib/crypto";
import {
  evaluateQuotaAndBackoff,
  getUtcDateString,
  shouldRunCompaction,
} from "@/lib/free-tier";
import { ingestBatchSchema } from "@/lib/validation";
import { logger } from "@/lib/logger";

function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(pls_dev_[A-Za-z0-9]+)$/i);
  return match ? match[1] : null;
}

export async function POST(request: Request) {
  try {
    const rawToken = extractBearerToken(request.headers.get("authorization"));
    if (!rawToken) {
      return NextResponse.json(
        {
          error: "Missing or malformed device authentication token",
          code: "DEVICE_UNAUTHORIZED",
        },
        { status: 401 }
      );
    }

    const tokenHash = hashSecretToken(rawToken);
    const admin = createServiceRoleClient();

    const { data: device, error: deviceLookupError } = await admin
      .from("registered_devices")
      .select(
        "id, user_id, status, daily_request_count, daily_quota_date"
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (deviceLookupError || !device) {
      return NextResponse.json(
        { error: "Unknown device credential", code: "DEVICE_UNAUTHORIZED" },
        { status: 401 }
      );
    }

    if (device.status !== "active") {
      return NextResponse.json(
        { error: "Device has been revoked", code: "DEVICE_REVOKED" },
        { status: 401 }
      );
    }

    // Fetch user free-tier preferences (or synthesize defaults if missing)
    const { data: prefsRow } = await admin
      .from("user_preferences")
      .select("*")
      .eq("user_id", device.user_id)
      .maybeSingle();

    const now = new Date();
    const todayUtc = getUtcDateString(now);

    const prefs = {
      upload_interval_ms:
        prefsRow?.upload_interval_ms ??
        Number(process.env.PULSE_DEFAULT_UPLOAD_INTERVAL_MS || 5000),
      high_freq_interval_ms: prefsRow?.high_freq_interval_ms ?? 1500,
      high_freq_until: prefsRow?.high_freq_until ?? null,
      retention_days:
        prefsRow?.retention_days ??
        Number(process.env.PULSE_DEFAULT_RETENTION_DAYS || 7),
      daily_request_limit:
        prefsRow?.daily_request_limit ??
        Number(process.env.PULSE_DEFAULT_DAILY_REQUEST_LIMIT || 10000),
      daily_request_count: prefsRow?.daily_request_count ?? 0,
      daily_quota_date: prefsRow?.daily_quota_date ?? todayUtc,
      last_compaction_at: prefsRow?.last_compaction_at ?? null,
    };

    const quota = evaluateQuotaAndBackoff({
      dailyRequestCount: prefs.daily_request_count,
      dailyRequestLimit: prefs.daily_request_limit,
      dailyQuotaDate: prefs.daily_quota_date,
      baseUploadIntervalMs: prefs.upload_interval_ms,
      highFreqIntervalMs: prefs.high_freq_interval_ms,
      highFreqUntil: prefs.high_freq_until,
      now,
    });

    if (!quota.allowed) {
      logger.warn("daily_quota_suspended", {
        userId: device.user_id,
        deviceId: device.id,
      });
      const retrySeconds = quota.suspendUntil
        ? Math.max(
            60,
            Math.ceil(
              (new Date(quota.suspendUntil).getTime() - now.getTime()) / 1000
            )
          )
        : 3600;

      return NextResponse.json(
        {
          error:
            "Daily free-tier request limit reached. Watch should buffer readings locally until quota resets at UTC midnight.",
          code: "DAILY_LIMIT_SUSPENDED",
          syncConfig: {
            uploadIntervalMs: quota.recommendedIntervalMs,
            backoffLevel: quota.backoffLevel,
            highFrequencyActive: false,
            quotaRemaining: 0,
            suspendUntil: quota.suspendUntil,
          },
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retrySeconds),
          },
        }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = ingestBatchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid measurement batch",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const sortedMeasurements = [...payload.measurements].sort(
      (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt)
    );

    // Optional monitoring session tracking
    let sessionId: string | null = null;
    if (payload.clientSessionKey) {
      const batchBpms = sortedMeasurements.map((m) => m.bpm);
      const batchMin = Math.min(...batchBpms);
      const batchMax = Math.max(...batchBpms);
      const batchAvg =
        Math.round(
          (batchBpms.reduce((acc, v) => acc + v, 0) / batchBpms.length) * 100
        ) / 100;

      const { data: existingSession } = await admin
        .from("monitoring_sessions")
        .select("id, min_bpm, max_bpm, avg_bpm, sample_count")
        .eq("user_id", device.user_id)
        .eq("client_session_key", payload.clientSessionKey)
        .maybeSingle();

      if (existingSession) {
        sessionId = existingSession.id;
        const totalSamples =
          existingSession.sample_count + sortedMeasurements.length;
        const prevSum =
          Number(existingSession.avg_bpm ?? batchAvg) *
          existingSession.sample_count;
        const newAvg =
          Math.round(
            ((prevSum + batchAvg * sortedMeasurements.length) / totalSamples) *
              100
          ) / 100;

        await admin
          .from("monitoring_sessions")
          .update({
            min_bpm:
              existingSession.min_bpm !== null
                ? Math.min(existingSession.min_bpm, batchMin)
                : batchMin,
            max_bpm:
              existingSession.max_bpm !== null
                ? Math.max(existingSession.max_bpm, batchMax)
                : batchMax,
            avg_bpm: newAvg,
            sample_count: totalSamples,
            ended_at:
              sortedMeasurements[sortedMeasurements.length - 1].recordedAt,
          })
          .eq("id", existingSession.id);
      } else {
        const { data: createdSession } = await admin
          .from("monitoring_sessions")
          .insert({
            user_id: device.user_id,
            device_id: device.id,
            client_session_key: payload.clientSessionKey,
            mode: payload.monitoringMode,
            label: payload.sessionLabel ?? null,
            started_at: sortedMeasurements[0].recordedAt,
            ended_at:
              sortedMeasurements[sortedMeasurements.length - 1].recordedAt,
            min_bpm: batchMin,
            max_bpm: batchMax,
            avg_bpm: batchAvg,
            sample_count: sortedMeasurements.length,
          })
          .select("id")
          .maybeSingle();

        sessionId = createdSession?.id ?? null;
      }
    }

    // Bulk insert measurements in a single database round-trip
    const rowsToInsert = sortedMeasurements.map((m) => ({
      user_id: device.user_id,
      device_id: device.id,
      session_id: sessionId,
      bpm: m.bpm,
      accuracy: m.accuracy,
      monitoring_mode: payload.monitoringMode,
      recorded_at: new Date(m.recordedAt).toISOString(),
    }));

    const { error: insertError } = await admin
      .from("heart_rate_measurements")
      .insert(rowsToInsert);

    if (insertError) {
      logger.error("batch_insert_failed", {
        userId: device.user_id,
        deviceId: device.id,
        batchSize: rowsToInsert.length,
      });
      return NextResponse.json(
        { error: "Failed to store measurement batch" },
        { status: 500 }
      );
    }

    // Monotonically advance `latest_device_readings` (the ONLY Realtime table)
    const newest = sortedMeasurements[sortedMeasurements.length - 1];
    const newestIso = new Date(newest.recordedAt).toISOString();

    const { data: currentLatest } = await admin
      .from("latest_device_readings")
      .select("recorded_at")
      .eq("device_id", device.id)
      .maybeSingle();

    const shouldAdvanceLatest =
      !currentLatest ||
      Date.parse(newestIso) >= Date.parse(currentLatest.recorded_at);

    if (shouldAdvanceLatest) {
      await admin.from("latest_device_readings").upsert(
        {
          device_id: device.id,
          user_id: device.user_id,
          bpm: newest.bpm,
          accuracy: newest.accuracy,
          monitoring_mode: payload.monitoringMode,
          battery_level: payload.batteryLevel ?? null,
          pending_buffer_count: payload.pendingBufferCount,
          recorded_at: newestIso,
          updated_at: now.toISOString(),
        },
        { onConflict: "device_id" }
      );
    }

    // Update device health & daily quota counters
    const deviceDailyCount =
      device.daily_quota_date === todayUtc
        ? device.daily_request_count + 1
        : 1;

    await Promise.all([
      admin
        .from("registered_devices")
        .update({
          monitoring_mode: payload.monitoringMode,
          battery_level:
            payload.batteryLevel !== undefined ? payload.batteryLevel : undefined,
          app_version: payload.appVersion ?? undefined,
          pending_buffer_count: payload.pendingBufferCount,
          daily_request_count: deviceDailyCount,
          daily_quota_date: todayUtc,
          last_seen_at: now.toISOString(),
        })
        .eq("id", device.id),
      admin.from("user_preferences").upsert(
        {
          user_id: device.user_id,
          daily_request_count: quota.nextRequestCount,
          daily_quota_date: quota.effectiveQuotaDate,
        },
        { onConflict: "user_id" }
      ),
    ]);

    // Throttled routine retention maintenance (aggregates >7d raw rows into 1m stats & prunes)
    if (shouldRunCompaction(prefs.last_compaction_at, now)) {
      await admin.rpc("compact_and_prune_user_measurements", {
        p_user_id: device.user_id,
        p_retention_days: prefs.retention_days,
      });
    }

    // Privacy rule: log batch count & device ID only — NEVER BPM values or credentials
    logger.info("batch_ingested", {
      deviceId: device.id,
      acceptedCount: rowsToInsert.length,
      backoffLevel: quota.backoffLevel,
    });

    return NextResponse.json({
      accepted: rowsToInsert.length,
      syncConfig: {
        uploadIntervalMs: quota.recommendedIntervalMs,
        backoffLevel: quota.backoffLevel,
        highFrequencyActive: quota.highFrequencyActive,
        highFreqUntil: prefs.high_freq_until,
        quotaRemaining: quota.quotaRemaining,
        suspendUntil: null,
      },
    });
  } catch (err) {
    logger.error("ingest_route_exception", { error: err });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
