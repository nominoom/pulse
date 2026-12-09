import { z } from "zod";

const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000; // 2 minutes clock skew tolerance
const MAX_PAST_AGE_MS = 7 * 24 * 60 * 60 * 1000; // Reject timestamps older than 7 days

function validSensorTimestamp(label: string) {
  return z
    .string()
    .datetime({ offset: true, message: `${label} must be an ISO-8601 timestamp with timezone` })
    .refine(
      (iso) => {
        const ts = Date.parse(iso);
        const now = Date.now();
        return !Number.isNaN(ts) && ts <= now + MAX_FUTURE_SKEW_MS && ts >= now - MAX_PAST_AGE_MS;
      },
      { message: `${label} timestamp is out of acceptable clock bounds` }
    );
}

const heartRateSampleSchema = z
  .object({
    value: z.number().int().min(25).max(250),
    measuredAt: validSensorTimestamp("heartRate.measuredAt"),
    source: z.enum(["health_connect", "wear_data_layer"]).optional(),
  })
  .strict();

const restingHeartRateSampleSchema = z
  .object({
    value: z.number().int().min(25).max(220),
    measuredAt: validSensorTimestamp("restingHeartRate.measuredAt"),
  })
  .strict();

const dailyStepsSampleSchema = z
  .object({
    value: z.number().int().min(0).max(250000),
    measuredAt: validSensorTimestamp("dailySteps.measuredAt"),
  })
  .strict();

const dailyCaloriesSampleSchema = z
  .object({
    value: z.number().int().min(0).max(30000),
    measuredAt: validSensorTimestamp("dailyCalories.measuredAt"),
  })
  .strict();

const sleepDurationSampleSchema = z
  .object({
    value: z.number().int().min(0).max(1440),
    measuredAt: validSensorTimestamp("sleepDuration.measuredAt"),
  })
  .strict();

const hrvSampleSchema = z
  .object({
    value: z.number().min(1).max(400),
    measuredAt: validSensorTimestamp("hrv.measuredAt"),
  })
  .strict();

const spo2SampleSchema = z
  .object({
    value: z.number().min(50).max(100),
    measuredAt: validSensorTimestamp("spo2.measuredAt"),
  })
  .strict();

const watchBatterySampleSchema = z
  .object({
    value: z.number().int().min(0).max(100),
    measuredAt: validSensorTimestamp("watchBattery.measuredAt"),
  })
  .strict();

export const healthUpdateSchema = z
  .object({
    sharingEnabled: z.boolean(),
    activeMode: z.boolean().optional().default(false),
    allowedMetrics: z
      .object({
        heartRate: z.boolean().optional(),
        restingHeartRate: z.boolean().optional(),
        dailySteps: z.boolean().optional(),
        dailyCalories: z.boolean().optional(),
        sleepDuration: z.boolean().optional(),
        hrv: z.boolean().optional(),
        spo2: z.boolean().optional(),
        watchBattery: z.boolean().optional(),
      })
      .strict(),
    metrics: z
      .object({
        heartRate: heartRateSampleSchema.optional(),
        restingHeartRate: restingHeartRateSampleSchema.optional(),
        dailySteps: dailyStepsSampleSchema.optional(),
        dailyCalories: dailyCaloriesSampleSchema.optional(),
        sleepDuration: sleepDurationSampleSchema.optional(),
        hrv: hrvSampleSchema.optional(),
        spo2: spo2SampleSchema.optional(),
        watchBattery: watchBatterySampleSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
