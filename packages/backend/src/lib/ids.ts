import { createHash, randomBytes, randomUUID } from "node:crypto";
import { init } from "@paralleldrive/cuid2";

// 25 lowercase alphanumerics starting with a letter (cuid2): matches ^[a-zA-Z0-9_-]{1,80}$.
const cuid25 = init({ length: 25 });

export function newArticleId(): string {
  return cuid25();
}

export function newUuid(): string {
  return randomUUID();
}

export function newShortId(bytes = 9): string {
  return randomBytes(bytes).toString("base64url");
}

export const SHA256_HEX = /^[0-9a-f]{64}$/;

type HashInput = string | Uint8Array | readonly (string | Uint8Array)[];

// Process ordered parts without copying large binary payloads into a second buffer.
export function sha256(value: HashInput): string {
  const hash = createHash("sha256");
  for (const part of Array.isArray(value) ? value : [value]) hash.update(part);
  return hash.digest("hex");
}

export function shortHash(value: HashInput, length = 16): string {
  return sha256(value).slice(0, length);
}

/** Stable JSON (sorted keys) for hashing request identities and payloads. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}
