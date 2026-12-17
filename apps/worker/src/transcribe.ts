import { transcribeAudio } from "@tallyhand/extract";

import type { JobDeps } from "./deps.js";

export type TranscribeInput = {
  documentId: string;
};

export type Transcript = {
  text: string;
  language?: string;
};

/**
 * Transcribes a stored audio document. The text is not turned into a proposal.
 */
export async function transcribeSpeech(
  input: TranscribeInput,
  deps: JobDeps,
): Promise<Transcript> {
  const document = await deps.documents.get(input.documentId);
  if (document === undefined) {
    throw new Error("Document was not found");
  }
  if (!document.mime.startsWith("audio/")) {
    throw new Error("Only audio can be transcribed");
  }
  return transcribeAudio(deps.llm, Buffer.from(document.bytes), document.mime);
}
