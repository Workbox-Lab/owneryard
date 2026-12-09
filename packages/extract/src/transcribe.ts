import type { Llm } from "@tallyhand/llm";

/** Sends audio to the configured transcription route. */
export async function transcribeAudio(
  llm: Llm,
  audio: Buffer,
  mime: string,
): Promise<{ text: string; language?: string }> {
  if (audio.byteLength === 0) throw new Error("Audio is empty");
  if (mime.trim().length === 0) throw new Error("A media type is required");
  return llm.transcribe(audio, mime);
}
