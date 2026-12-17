import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Compares `X-Hub-Signature-256` with HMAC-SHA256 of the raw body.
 * The comparison hashes both strings first so the length does not leak.
 */
export function signaturesMatch(
  secret: string,
  body: Uint8Array,
  header: string | undefined,
): boolean {
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const presented = header ?? "";
  return timingSafeEqual(digest(expected), digest(presented));
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
