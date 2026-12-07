import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  generateOpaqueToken,
  generatePairingCode,
  hashPairingCode,
  hashSecretToken,
  verifySecretHash,
} from "@/lib/crypto";
import { sanitizeLogMetadata } from "@/lib/logger";
import { createServiceRoleClient } from "@/lib/supabase/admin";

function collectSourceFiles(dir: string, extRegex: RegExp): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full, extRegex));
    } else if (extRegex.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Authentication, Token Hashing, and Privacy Guarantees", () => {
  it("hashes opaque device tokens deterministically and verifies in constant time", () => {
    const generated = generateOpaqueToken("dev", "test-pepper-123");
    expect(generated.rawToken).toMatch(/^pls_dev_[0-9a-f]{48}$/);
    expect(generated.tokenHash).not.toContain(generated.rawToken);
    expect(
      verifySecretHash(generated.rawToken, generated.tokenHash, "test-pepper-123")
    ).toBe(true);
    expect(
      verifySecretHash("pls_dev_wrong", generated.tokenHash, "test-pepper-123")
    ).toBe(false);
    expect(hashSecretToken(generated.rawToken, "other-pepper")).not.toBe(
      generated.tokenHash
    );
  });

  it("generates unambiguous 6-character pairing codes and normalizes hyphens/case", () => {
    for (let i = 0; i < 25; i++) {
      const pair = generatePairingCode("pepper");
      expect(pair.rawCode).toHaveLength(6);
      expect(pair.rawCode).not.toMatch(/[0O1IL]/);
      expect(hashPairingCode(pair.formattedCode.toLowerCase(), "pepper")).toBe(
        pair.codeHash
      );
    }
  });

  it("redacts BPM readings, measurement arrays, and secret tokens from logs", () => {
    const scrubbed = sanitizeLogMetadata({
      deviceId: "uuid-123",
      bpm: 142,
      min_bpm: 60,
      measurements: [{ bpm: 142 }],
      deviceToken: "pls_dev_abcdef123456",
      authorization: "Bearer pls_dev_abcdef123456",
      note: "Header Bearer pls_obs_99887766 encountered",
    }) as Record<string, unknown>;

    expect(scrubbed.deviceId).toBe("uuid-123");
    expect(scrubbed.bpm).toBe("[REDACTED]");
    expect(scrubbed.min_bpm).toBe("[REDACTED]");
    expect(scrubbed.measurements).toBe("[REDACTED]");
    expect(scrubbed.deviceToken).toBe("[REDACTED]");
    expect(scrubbed.authorization).toBe("[REDACTED]");
    expect(scrubbed.note).toBe("Header Bearer [REDACTED] encountered");
  });

  it("blocks service-role client creation in browser context and never leaks key to client/wear-os", () => {
    const g = globalThis as unknown as { window?: unknown };
    g.window = {};
    try {
      expect(() => createServiceRoleClient()).toThrow(/SECURITY VIOLATION/);
    } finally {
      delete g.window;
    }

    // Verify no `"use client"` file or Wear OS file references SUPABASE_SERVICE_ROLE_KEY
    const webDir = path.resolve(__dirname, "..");
    const wearDir = path.resolve(__dirname, "../../wear-os");

    for (const file of collectSourceFiles(webDir, /\.(ts|tsx)$/)) {
      if (file.includes("tests")) continue;
      const content = fs.readFileSync(file, "utf8");
      if (content.includes('"use client"') || content.includes("'use client'")) {
        expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
        expect(content).not.toContain("lib/supabase/admin");
      }
    }

    for (const file of collectSourceFiles(wearDir, /\.(kt|kts|xml|properties)$/)) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(content).not.toContain("service_role");
    }
  });
});
