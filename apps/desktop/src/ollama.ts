export type OllamaModel = {
  name: string;
  chat: boolean;
  vision: boolean;
  tools: boolean;
  transcribe: boolean;
};

export type OllamaReport = {
  reachable: boolean;
  version: string;
  models: OllamaModel[];
};

export type LocalModels = {
  chat: string;
  vision: string;
  transcribe: string;
  cheap: string;
};

export type ProbeReport = {
  model: string;
  chat: boolean;
  vision: boolean;
  tools: boolean;
  transcribe: boolean;
};

export const emptyModels: LocalModels = {
  chat: "",
  vision: "",
  transcribe: "",
  cheap: "",
};

/** Settings copy for the local model screen. */
export function ollamaExplanation(report: OllamaReport): string {
  if (!report.reachable) {
    return "Ollama was not found at 127.0.0.1:11434. Install Ollama yourself from https://ollama.com/download, then check again. This app does not include an installer and does not download a model.";
  }
  const version =
    report.version.trim().length > 0 ? ` ${report.version.trim()}` : "";
  if (report.models.length === 0) {
    return `Ollama${version} is running at 127.0.0.1:11434. No model is installed. Pull a model with Ollama, then pick it here. This app does not download a model and does not switch to a cloud provider.`;
  }
  return `Ollama${version} is running at 127.0.0.1:11434. Pick an installed model. This app does not download a model and does not switch to a cloud provider.`;
}

/** Models that can fill one local role. */
export function modelsFor(
  report: OllamaReport,
  role: keyof LocalModels,
): OllamaModel[] {
  switch (role) {
    case "chat":
    case "cheap":
      return report.models.filter((model) => model.chat);
    case "vision":
      return report.models.filter((model) => model.vision);
    case "transcribe":
      return report.models.filter((model) => model.transcribe);
    default: {
      const unreachable: never = role;
      return unreachable;
    }
  }
}

/** Short result of a capability probe. */
export function probeNotice(probe: ProbeReport): string {
  const flags = [
    probe.chat ? "chat" : "",
    probe.vision ? "vision" : "",
    probe.tools ? "tools" : "",
    probe.transcribe ? "transcription" : "",
  ].filter((flag) => flag.length > 0);
  if (flags.length === 0) {
    return `${probe.model} reported no chat, vision, tools, or transcription.`;
  }
  return `${probe.model} can do ${flags.join(", ")}.`;
}
