import { z } from "zod";

import { createLlm } from "./provider.js";
import type {
  CapabilityCheck,
  CapabilityName,
  Llm,
  ModelRoles,
  ProbeReport,
} from "./types.js";

const probeSchema = z.object({ ok: z.boolean() });

const probeTool = {
  name: "probe",
  description: "Reply with ok.",
  inputSchema: probeSchema,
};

/**
 * Checks streaming, tool calling, image input, and transcription through `Llm`.
 * The caller supplies the client, so a scripted model can stand in for a live one.
 */
export async function probeCapabilities(llm: Llm): Promise<ProbeReport> {
  const checks = await Promise.all([
    check("streaming", () => probeStreaming(llm)),
    check("tool-calling", () => probeTools(llm)),
    check("image-input", () => probeVision(llm)),
    check("transcription", () => probeTranscription(llm)),
  ]);
  const failed = checks.find((item) => item.status === "fail");
  return {
    status: failed === undefined ? "passed" : "failed",
    checks,
    ...(failed === undefined ? {} : { reason: failed.detail }),
  };
}

/**
 * Runs the capability probe only when `live` is set and every keyed route has a secret.
 * Otherwise it returns skipped and does not call the network.
 */
export async function probeConfigured(input: {
  roles: ModelRoles;
  resolveApiKey: (apiKeyRef: string) => string | undefined;
  live?: boolean;
  fetch?: typeof fetch;
  ollamaBaseUrl?: string;
}): Promise<ProbeReport> {
  if (input.live !== true) {
    return skipped("Live probe was not requested.");
  }
  const missing = missingKey(input.roles, input.resolveApiKey);
  if (missing !== undefined) {
    return skipped(`No API key configured for ${missing}.`);
  }
  const llm = createLlm({
    roles: input.roles,
    resolveApiKey: input.resolveApiKey,
    ...(input.fetch !== undefined ? { fetch: input.fetch } : {}),
    ...(input.ollamaBaseUrl !== undefined
      ? { ollamaBaseUrl: input.ollamaBaseUrl }
      : {}),
  });
  return probeCapabilities(llm);
}

function skipped(reason: string): ProbeReport {
  return { status: "skipped", reason, checks: [] };
}

function missingKey(
  roles: ModelRoles,
  resolveApiKey: (apiKeyRef: string) => string | undefined,
): string | undefined {
  const routes = [
    ["chat", roles.chat],
    ["vision", roles.vision],
    ["transcribe", roles.transcribe],
  ] as const;
  for (const [name, route] of routes) {
    if (route === undefined || !providerNeedsKey(route.provider)) continue;
    const key =
      route.apiKeyRef === undefined
        ? undefined
        : resolveApiKey(route.apiKeyRef);
    if (key === undefined || key.length === 0) return name;
  }
  return undefined;
}

function providerNeedsKey(provider: ModelRoles["chat"]["provider"]): boolean {
  switch (provider) {
    case "openai-compatible":
    case "anthropic":
      return true;
    case "ollama":
      return false;
    default: {
      const unexpected: never = provider;
      throw new Error(String(unexpected));
    }
  }
}

async function check(
  name: CapabilityName,
  run: () => Promise<string>,
): Promise<CapabilityCheck> {
  try {
    return { name, status: "pass", detail: await run() };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Probe failed";
    return { name, status: "fail", detail: message };
  }
}

async function probeStreaming(llm: Llm): Promise<string> {
  let text = "";
  for await (const event of llm.streamChat({
    messages: [{ role: "user", content: "ping" }],
  })) {
    switch (event.type) {
      case "text":
        text += event.text;
        break;
      case "error":
        throw new Error(event.message);
      case "tool-call":
      case "done":
        break;
      default: {
        const unexpected: never = event;
        throw new Error(String(unexpected));
      }
    }
  }
  if (text.length === 0) throw new Error("The stream produced no text");
  return "streamed text";
}

async function probeTools(llm: Llm): Promise<string> {
  for await (const event of llm.streamChat({
    messages: [{ role: "user", content: "ping" }],
    tools: [probeTool],
  })) {
    switch (event.type) {
      case "tool-call":
        return `called ${event.name}`;
      case "error":
        throw new Error(event.message);
      case "text":
      case "done":
        break;
      default: {
        const unexpected: never = event;
        throw new Error(String(unexpected));
      }
    }
  }
  throw new Error("The model did not call a tool");
}

async function probeVision(llm: Llm): Promise<string> {
  const result = await llm.extractStructured({
    schema: probeSchema,
    images: [Buffer.from([0])],
    text: "probe",
  });
  if (result.value.ok !== true) throw new Error("Image input was not accepted");
  return "read an image";
}

async function probeTranscription(llm: Llm): Promise<string> {
  const result = await llm.transcribe(Buffer.from("probe"), "audio/wav");
  if (result.text.length === 0) throw new Error("Transcription was empty");
  return "transcribed audio";
}
