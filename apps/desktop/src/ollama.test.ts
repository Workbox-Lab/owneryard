import { describe, expect, it } from "vitest";

import {
  emptyModels,
  modelsFor,
  ollamaExplanation,
  probeNotice,
  type OllamaReport,
} from "./ollama";

const missing: OllamaReport = {
  reachable: false,
  version: "",
  models: [],
};

const empty: OllamaReport = {
  reachable: true,
  version: "0.40.21",
  models: [],
};

const installed: OllamaReport = {
  reachable: true,
  version: "0.40.21",
  models: [
    {
      name: "chat-local",
      chat: true,
      vision: false,
      tools: true,
      transcribe: false,
    },
    {
      name: "see-local",
      chat: true,
      vision: true,
      tools: false,
      transcribe: false,
    },
  ],
};

describe("local Ollama settings", () => {
  it("explains how to install Ollama when it is missing", () => {
    const text = ollamaExplanation(missing);
    expect(text).toContain("127.0.0.1:11434");
    expect(text).toContain("Install Ollama yourself");
    expect(text).toContain("does not include an installer");
    expect(text).toContain("does not download a model");
    expect(text.toLowerCase()).not.toContain("openai");
    expect(text.toLowerCase()).not.toContain("anthropic");
  });

  it("says a running daemon has no model and does not fall back", () => {
    const text = ollamaExplanation(empty);
    expect(text).toContain("Ollama 0.40.21 is running at 127.0.0.1:11434");
    expect(text).toContain("No model is installed");
    expect(text).toContain("does not download a model");
    expect(text).toContain("does not switch to a cloud provider");
  });

  it("offers only installed models for each role", () => {
    expect(modelsFor(installed, "chat").map((model) => model.name)).toEqual([
      "chat-local",
      "see-local",
    ]);
    expect(modelsFor(installed, "vision").map((model) => model.name)).toEqual([
      "see-local",
    ]);
    expect(modelsFor(installed, "transcribe")).toEqual([]);
    expect(modelsFor(empty, "chat")).toEqual([]);
    expect(emptyModels.chat).toBe("");
  });

  it("describes a capability probe without naming a cloud provider", () => {
    const text = probeNotice({
      model: "see-local",
      chat: true,
      vision: true,
      tools: false,
      transcribe: false,
    });
    expect(text).toBe("see-local can do chat, vision.");
    expect(text.toLowerCase()).not.toContain("openai");
  });
});
