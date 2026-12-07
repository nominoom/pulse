import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migrationsDir = path.resolve(__dirname, "../../supabase/migrations");

function readAllMigrations(): string {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  expect(files.length).toBeGreaterThanOrEqual(3);
  return files
    .map((f) => fs.readFileSync(path.join(migrationsDir, f), "utf8"))
    .join("\n");
}

describe("Supabase PostgreSQL Database & RLS Architecture", () => {
  const sql = readAllMigrations();

  const requiredTables = [
    "user_profiles",
    "user_preferences",
    "registered_devices",
    "device_pairing_codes",
    "monitoring_sessions",
    "heart_rate_measurements",
    "latest_device_readings",
    "aggregated_heart_rate_stats",
  ];

  it("defines all required tables with foreign keys to auth.users", () => {
    for (const table of requiredTables) {
      expect(sql).toMatch(
        new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}`, "i")
      );
    }
    expect(sql).toMatch(/references\s+auth\.users\(id\)\s+on\s+delete\s+cascade/i);
  });

  it("enables Row Level Security and auth.uid() policies on every table", () => {
    for (const table of requiredTables) {
      expect(sql).toMatch(
        new RegExp(
          `alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`,
          "i"
        )
      );
    }
    expect(sql).toMatch(/using\s*\(\(select\s+auth\.uid\(\)\)\s*=\s*user_id\)/i);
  });

  it("stores only hashed token/code representations and never raw tokens", () => {
    expect(sql).toContain("token_hash text not null unique");
    expect(sql).toContain("code_hash text not null unique");
    expect(sql).not.toMatch(/\bdevice_token\s+text\b/i);
    expect(sql).not.toMatch(/\bpairing_code\s+text\b/i);
  });

  it("publishes ONLY latest_device_readings to supabase_realtime", () => {
    expect(sql).toMatch(
      /alter\s+publication\s+supabase_realtime\s+add\s+table\s+public\.latest_device_readings/i
    );
    expect(sql).not.toMatch(
      /alter\s+publication\s+supabase_realtime\s+add\s+table\s+public\.heart_rate_measurements/i
    );
  });

  it("compacts expired raw rows into 1-minute aggregated_heart_rate_stats and restricts execution to service_role", () => {
    expect(sql).toMatch(/create\s+or\s+replace\s+function\s+public\.compact_and_prune_user_measurements/i);
    expect(sql).toMatch(/date_trunc\('minute',\s*recorded_at\)/i);
    expect(sql).toMatch(/grant\s+execute\s+on\s+function\s+public\.compact_and_prune_user_measurements.*to\s+service_role/i);
  });
});
