import { z } from "zod";

export const createPairingCodeSchema = z.object({
  deviceName: z
    .string()
    .trim()
    .min(1, "Device name is required")
    .max(60, "Device name must be 60 characters or less")
    .default("Google Pixel Watch"),
});

export const claimPairingCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, "Pairing code must be at least 6 characters")
    .max(10, "Invalid pairing code"),
  deviceName: z.string().trim().min(1).max(60).optional(),
  deviceModel: z.string().trim().min(1).max(80).default("Google Pixel Watch"),
  appVersion: z.string().trim().max(32).optional(),
});

export const singleMeasurementSchema = z.object({
  bpm: z.number().int().min(20).max(260),
  recordedAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), "Invalid ISO-8601 timestamp"),
  accuracy: z
    .enum(["high", "medium", "low", "unreliable", "unknown"])
    .default("unknown"),
});

export const ingestBatchSchema = z.object({
  measurements: z
    .array(singleMeasurementSchema)
    .min(1, "At least one measurement is required")
    .max(250, "Maximum 250 measurements per batch"),
  monitoringMode: z
    .enum(["active", "passive", "high_frequency"])
    .default("active"),
  batteryLevel: z.number().int().min(0).max(100).nullable().optional(),
  pendingBufferCount: z.number().int().min(0).max(100000).default(0),
  clientSessionKey: z.string().trim().min(4).max(80).nullable().optional(),
  sessionLabel: z.string().trim().max(80).nullable().optional(),
  appVersion: z.string().trim().max(32).optional(),
});

export const updatePreferencesSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  restingHrBaseline: z.number().int().min(30).max(140).nullable().optional(),
  maxHrEstimate: z.number().int().min(100).max(240).nullable().optional(),
  uploadIntervalMs: z.number().int().min(1000).max(300000).optional(),
  highFreqIntervalMs: z.number().int().min(1000).max(10000).optional(),
  enableHighFreqMinutes: z.number().int().min(0).max(60).optional(),
  retentionDays: z.number().int().min(1).max(30).optional(),
  dailyRequestLimit: z.number().int().min(100).max(100000).optional(),
  lowHrAlertBpm: z.number().int().min(25).max(100).optional(),
  highHrAlertBpm: z.number().int().min(90).max(250).optional(),
  obsOverlayEnabled: z.boolean().optional(),
  rotateObsToken: z.boolean().optional(),
  baymaxEnabled: z.boolean().optional(),
  rotateBaymaxToken: z.boolean().optional(),
  privacyAcknowledged: z.boolean().optional(),
});
