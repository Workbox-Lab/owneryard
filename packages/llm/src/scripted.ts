import type { ExtractArgs, Llm, StreamChatArgs, StreamEvent } from "./types.js";

export type ScriptedModel = {
  chat?: (args: StreamChatArgs) => readonly StreamEvent[];
  extract?: (args: ExtractArgs<unknown>) => { value: unknown; raw: unknown };
  transcribe?: (
    audio: Buffer,
    mime: string,
  ) => { text: string; language?: string };
};

/** A deterministic model. Tests use this instead of a live provider. */
export function createScriptedLlm(script: ScriptedModel): Llm {
  return {
    async *streamChat(args) {
      const events = script.chat?.(args) ?? [{ type: "text", text: "" }];
      for (const event of events) {
        yield event;
      }
      if (!events.some((event) => event.type === "done")) {
        yield { type: "done" };
      }
    },
    async extractStructured(args) {
      if (script.extract === undefined) {
        throw new Error("This scripted model has no extraction");
      }
      const result = script.extract(args);
      const parsed = args.schema.safeParse(result.value);
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? "Invalid object");
      }
      return { value: parsed.data, raw: result.raw };
    },
    async transcribe(audio, mime) {
      if (script.transcribe === undefined) {
        throw new Error("This scripted model has no transcription");
      }
      return script.transcribe(audio, mime);
    },
  };
}
