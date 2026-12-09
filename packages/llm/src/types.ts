import type { ZodType } from "zod";

/** Where a model call is sent. Model ids come from configuration, not from this package. */
export type ProviderKind = "openai-compatible" | "anthropic" | "ollama";

export type ModelRoute = {
  provider: ProviderKind;
  /** For example an OpenAI-compatible `/v1` root. Ollama defaults when this is omitted. */
  baseUrl?: string;
  /** Name of a secret. This is never the key itself. */
  apiKeyRef?: string;
  model: string;
};

export type ModelRoles = {
  chat: ModelRoute;
  vision: ModelRoute;
  transcribe?: ModelRoute;
  cheap?: ModelRoute;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: ZodType;
};

export type StreamChatArgs = {
  messages: readonly ChatMessage[];
  tools?: readonly ToolDefinition[];
  system?: string;
  signal?: AbortSignal;
};

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "tool-call"; name: string; input: unknown }
  | { type: "done" }
  | { type: "error"; message: string };

export type ExtractArgs<T> = {
  schema: ZodType<T>;
  images?: Buffer[];
  text?: string;
  signal?: AbortSignal;
};

/** One model client. Chat, vision, and transcription can use different routes. */
export type Llm = {
  streamChat(args: StreamChatArgs): AsyncIterable<StreamEvent>;
  extractStructured<T>(
    args: ExtractArgs<T>,
  ): Promise<{ value: T; raw: unknown }>;
  transcribe(
    audio: Buffer,
    mime: string,
  ): Promise<{ text: string; language?: string }>;
};

export type CapabilityName =
  "streaming" | "tool-calling" | "image-input" | "transcription";

export type CapabilityCheck = {
  name: CapabilityName;
  status: "pass" | "fail";
  detail: string;
};

export type ProbeReport = {
  status: "passed" | "failed" | "skipped";
  reason?: string;
  checks: readonly CapabilityCheck[];
};
