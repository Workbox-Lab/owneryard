import { createHash, randomUUID } from "node:crypto";

import { JOB, MAX_MEDIA_BYTES } from "./constants.js";
import type { JobDeps } from "./deps.js";

export type MediaDownloadInput = {
  url: string;
  mime: string;
  authorization?: string;
};

export type MediaDownloadResult = {
  documentId: string;
  sha256: string;
  mime: string;
  next: typeof JOB.extraction | typeof JOB.transcribe;
};

type MediaFamily = "document" | "audio";

/**
 * Downloads bytes from a caller-supplied URL, stores them, and names the
 * follow-up job. The URL is not constructed here.
 */
export async function downloadMedia(
  input: MediaDownloadInput,
  deps: JobDeps,
): Promise<MediaDownloadResult> {
  const mime = normalizeMime(input.mime);
  const family = mediaFamily(mime);
  if (family === undefined) {
    throw new Error(`Unsupported media type: ${input.mime}`);
  }
  assertHttpUrl(input.url);
  const response = await deps.fetch(input.url, authorizationHeader(input));
  if (!response.ok) {
    throw new Error(`Media download failed (${response.status})`);
  }
  if (
    response.contentLength !== undefined &&
    response.contentLength > MAX_MEDIA_BYTES
  ) {
    throw new Error("Media is larger than 16 MB");
  }
  const bytes = await response.bytes();
  if (bytes.byteLength === 0) {
    throw new Error("Media is empty");
  }
  if (bytes.byteLength > MAX_MEDIA_BYTES) {
    throw new Error("Media is larger than 16 MB");
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const documentId = randomUUID();
  await deps.documents.put({ documentId, bytes, mime, sha256 });
  return {
    documentId,
    sha256,
    mime,
    next: family === "audio" ? JOB.transcribe : JOB.extraction,
  };
}

function normalizeMime(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base.length === 0) {
    throw new Error("A media type is required");
  }
  return base;
}

function mediaFamily(mime: string): MediaFamily | undefined {
  switch (mime) {
    case "image/jpeg":
    case "image/png":
    case "image/webp":
    case "application/pdf":
      return "document";
    case "audio/ogg":
    case "audio/opus":
      return "audio";
    default:
      return undefined;
  }
}

function assertHttpUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Media URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Media URL must be http or https");
  }
}

function authorizationHeader(
  input: MediaDownloadInput,
): { headers: Record<string, string> } | undefined {
  const token = input.authorization?.trim();
  if (token === undefined || token.length === 0) {
    return undefined;
  }
  const value = token.toLowerCase().startsWith("bearer ")
    ? token
    : `Bearer ${token}`;
  return { headers: { authorization: value } };
}
