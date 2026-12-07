import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Unambiguous uppercase alphanumeric characters (excludes 0, O, 1, I, L)
const PAIRING_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const PAIRING_CODE_LENGTH = 6;

function getPepper(): string {
  return process.env.PULSE_TOKEN_PEPPER || "pulse-default-pepper-override-in-production";
}

/**
 * Computes a deterministic SHA-256 / HMAC-SHA-256 hex digest of a secret token or pairing code.
 * Plaintext tokens are NEVER persisted in PostgreSQL.
 */
export function hashSecretToken(rawSecret: string, customPepper?: string): string {
  const normalized = rawSecret.trim();
  const pepper = customPepper ?? getPepper();
  if (pepper) {
    return createHmac("sha256", pepper).update(normalized, "utf8").digest("hex");
  }
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

/**
 * Constant-time hash comparison to prevent timing side-channel attacks.
 */
export function verifySecretHash(rawSecret: string, expectedHexHash: string, customPepper?: string): boolean {
  const computedHex = hashSecretToken(rawSecret, customPepper);
  const a = Buffer.from(computedHex, "utf8");
  const b = Buffer.from(expectedHexHash, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function normalizePairingCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export function generatePairingCode(customPepper?: string): {
  rawCode: string;
  formattedCode: string;
  codeHash: string;
  codeHint: string;
} {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    code += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  const formattedCode = `${code.slice(0, 3)}-${code.slice(3)}`;
  return {
    rawCode: code,
    formattedCode,
    codeHash: hashSecretToken(`pair:${code}`, customPepper),
    codeHint: `${code.slice(0, 2)}••••`,
  };
}

export function hashPairingCode(inputCode: string, customPepper?: string): string {
  const normalized = normalizePairingCode(inputCode);
  return hashSecretToken(`pair:${normalized}`, customPepper);
}

export type PulseTokenKind = "dev" | "obs" | "bmx";

export function generateOpaqueToken(
  kind: PulseTokenKind,
  customPepper?: string
): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const entropy = randomBytes(24).toString("hex");
  const rawToken = `pls_${kind}_${entropy}`;
  const tokenHash = hashSecretToken(rawToken, customPepper);
  const tokenPrefix = `pls_${kind}_${entropy.slice(0, 4)}…${entropy.slice(-4)}`;
  return { rawToken, tokenHash, tokenPrefix };
}
