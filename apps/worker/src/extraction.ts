import { extractSlip, type ExtractedSlip } from "@tallyhand/extract";

import type { JobDeps } from "./deps.js";

export type ExtractionInput = {
  documentId: string;
};

/**
 * Runs slip extraction on a stored document. The bytes are data for the
 * model. Nothing is posted to the ledger.
 */
export async function extractDocument(
  input: ExtractionInput,
  deps: JobDeps,
): Promise<ExtractedSlip> {
  const document = await deps.documents.get(input.documentId);
  if (document === undefined) {
    throw new Error("Document was not found");
  }
  if (document.mime.startsWith("audio/")) {
    throw new Error("Audio is transcribed, not extracted");
  }
  return extractSlip(deps.llm, {
    images: [Buffer.from(document.bytes)],
    minConfidence: deps.minConfidence,
  });
}
