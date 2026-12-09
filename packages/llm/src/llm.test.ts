import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { probeCapabilities, probeConfigured } from "./probe.js";
import { DEFAULT_OLLAMA_BASE_URL, createLlm } from "./provider.js";
import { createScriptedLlm } from "./scripted.js";
import type { ModelRoles } from "./types.js";

const ROLES: ModelRoles = {
  chat: {
    provider: "openai-compatible",
    baseUrl: "http://models.test/v1",
    apiKeyRef: "LLM_CHAT_API_KEY",
    model: "chat-model",
  },
  vision: {
    provider: "openai-compatible",
    baseUrl: "http://models.test/v1",
    apiKeyRef: "LLM_VISION_API_KEY",
    model: "vision-model",
  },
  transcribe: {
    provider: "openai-compatible",
    baseUrl: "http://models.test/v1",
    apiKeyRef: "LLM_TRANSCRIBE_API_KEY",
    model: "speech-model",
  },
};

describe("scripted model", () => {
  it("streams, calls a tool, extracts, and transcribes without a network call", async () => {
    const llm = createScriptedLlm({
      chat: (args) =>
        args.tools !== undefined && args.tools.length > 0
          ? [
              {
                type: "tool-call",
                name: args.tools[0]?.name ?? "probe",
                input: { ok: true },
              },
            ]
          : [{ type: "text", text: "ok" }],
      extract: () => ({ value: { ok: true }, raw: { ok: true } }),
      transcribe: () => ({ text: "hello", language: "en" }),
    });
    const report = await probeCapabilities(llm);
    expect(report.status).toBe("passed");
    expect(report.checks.map((check) => check.status)).toEqual([
      "pass",
      "pass",
      "pass",
      "pass",
    ]);
  });

  it("rejects an extraction that does not match the schema", async () => {
    const llm = createScriptedLlm({
      extract: () => ({ value: { ok: "no" }, raw: { ok: "no" } }),
    });
    await expect(
      llm.extractStructured({ schema: z.object({ ok: z.boolean() }) }),
    ).rejects.toThrow();
  });
});

describe("capability probe", () => {
  it("skips the live probe when no API key is configured", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = () => {
      calls += 1;
      throw new Error("network");
    };
    const report = await probeConfigured({
      roles: ROLES,
      resolveApiKey: () => undefined,
      live: true,
      fetch: fetchImpl,
    });
    expect(report.status).toBe("skipped");
    expect(report.reason).toMatch(/No API key configured/);
    expect(calls).toBe(0);
  });

  it("does not call the network when a live probe was not requested", async () => {
    let calls = 0;
    const report = await probeConfigured({
      roles: ROLES,
      resolveApiKey: () => "present",
      fetch: () => {
        calls += 1;
        throw new Error("network");
      },
    });
    expect(report.status).toBe("skipped");
    expect(calls).toBe(0);
  });
});

describe("providers", () => {
  it("streams text from an OpenAI-compatible endpoint without a live key", async () => {
    const seen: { url: string; authorization: string | null }[] = [];
    const llm = createLlm({
      roles: ROLES,
      resolveApiKey: (name) => (name.length > 0 ? "test-key" : undefined),
      fetch: (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const headers = new Headers(init?.headers);
        seen.push({ url, authorization: headers.get("authorization") });
        const body = [
          'data: {"choices":[{"index":0,"delta":{"content":"pong"}}]}',
          "",
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
          "",
          "data: [DONE]",
          "",
        ].join("\n");
        return Promise.resolve(
          new Response(body, {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }),
        );
      },
    });
    const events = [];
    for await (const event of llm.streamChat({
      messages: [{ role: "user", content: "ping" }],
    })) {
      events.push(event);
    }
    expect(seen[0]?.url).toBe("http://models.test/v1/chat/completions");
    expect(seen[0]?.authorization).toBe("Bearer test-key");
    expect(events).toContainEqual({ type: "text", text: "pong" });
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("sends Ollama chat to the preset base URL and transcribes without a key", async () => {
    const urls: string[] = [];
    const llm = createLlm({
      roles: {
        chat: { provider: "ollama", model: "local-chat" },
        vision: { provider: "ollama", model: "local-vision" },
        transcribe: { provider: "ollama", model: "local-speech" },
      },
      resolveApiKey: () => undefined,
      fetch: (input) => {
        const url = input instanceof Request ? input.url : String(input);
        urls.push(url);
        if (url.endsWith("/audio/transcriptions")) {
          return Promise.resolve(
            Response.json({ text: "spoken", language: "en" }),
          );
        }
        const body = [
          'data: {"choices":[{"index":0,"delta":{"content":"local"}}]}',
          "",
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
          "",
          "data: [DONE]",
          "",
        ].join("\n");
        return Promise.resolve(
          new Response(body, {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }),
        );
      },
    });
    const events = [];
    for await (const event of llm.streamChat({
      messages: [{ role: "user", content: "ping" }],
    })) {
      events.push(event);
    }
    expect(urls[0]).toBe(`${DEFAULT_OLLAMA_BASE_URL}/chat/completions`);
    expect(events).toContainEqual({ type: "text", text: "local" });
    await expect(
      llm.transcribe(Buffer.from("audio"), "audio/wav"),
    ).resolves.toEqual({
      text: "spoken",
      language: "en",
    });
    expect(urls.some((url) => url.endsWith("/audio/transcriptions"))).toBe(
      true,
    );
  });

  it("refuses transcription on the anthropic route before any request", async () => {
    let calls = 0;
    const llm = createLlm({
      roles: {
        chat: {
          provider: "anthropic",
          apiKeyRef: "LLM_CHAT_API_KEY",
          model: "chat-model",
        },
        vision: {
          provider: "anthropic",
          apiKeyRef: "LLM_VISION_API_KEY",
          model: "vision-model",
        },
        transcribe: {
          provider: "anthropic",
          apiKeyRef: "LLM_TRANSCRIBE_API_KEY",
          model: "speech-model",
        },
      },
      resolveApiKey: () => "test-key",
      fetch: () => {
        calls += 1;
        throw new Error("network");
      },
    });
    await expect(
      llm.transcribe(Buffer.from("audio"), "audio/wav"),
    ).rejects.toThrow(/does not transcribe/);
    expect(calls).toBe(0);
  });
});

describe("provider boundary", () => {
  it("does not hard-code a model id or a country rule", () => {
    const root = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(root).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
    );
    const combined = files
      .map((name) => readFileSync(join(root, name), "utf8"))
      .join("\n")
      .replaceAll(/ollama/gi, "");
    for (const token of [
      "gpt-",
      "claude-",
      "llama",
      "qwen",
      "ZAR",
      "Rand",
      "15%",
      "15/115",
      "IN-ZR",
      "fuel",
      "Owneryard",
      "country-za",
    ]) {
      expect(combined, token).not.toContain(token);
    }
  });
});
