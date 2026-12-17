import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/** Digits only, so `+27 82 123 4567` and `27821234567` compare equal. */
export function phoneDigits(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    throw new Error("A phone number must be 8 to 15 digits");
  }
  return digits;
}

export function phoneHash(digits: string): string {
  return createHash("sha256").update(digits).digest("hex");
}

export function codeHash(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** Seals a phone number. The stored value is not the number itself. */
export function sealPhone(secret: string, digits: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(secret), iv);
  const ciphertext = Buffer.concat([
    cipher.update(digits, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

/** Opens a value from {@link sealPhone}. Used to check a link code. */
export function openPhone(secret: string, sealed: string): string {
  const bytes = Buffer.from(sealed, "base64");
  const iv = bytes.subarray(0, 12);
  const tag = bytes.subarray(12, 28);
  const ciphertext = bytes.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", sealKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}

function sealKey(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}
