import { useEffect, useState } from "react";

import {
  detectOllama,
  loadLocalModels,
  probeOllamaModel,
  saveLocalModels,
} from "./bridge";
import {
  emptyModels,
  modelsFor,
  ollamaExplanation,
  probeNotice,
  type LocalModels,
  type OllamaReport,
} from "./ollama";

const roles: { key: keyof LocalModels; label: string }[] = [
  { key: "chat", label: "Chat" },
  { key: "vision", label: "Vision" },
  { key: "transcribe", label: "Transcription" },
  { key: "cheap", label: "Cheaper route" },
];

/** Local-mode model settings. Detection stays on this computer. */
export function LocalModelsPanel() {
  const [report, setReport] = useState<OllamaReport | null>(null);
  const [choice, setChoice] = useState<LocalModels>(emptyModels);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  async function refresh(): Promise<void> {
    setPending(true);
    try {
      const detected = await detectOllama();
      const saved = await loadLocalModels();
      setReport(detected);
      setChoice(saved);
      setNotice("");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function onSave(): Promise<void> {
    setPending(true);
    try {
      const saved = await saveLocalModels(choice);
      setChoice(saved);
      setNotice("Local model choices saved.");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function onProbe(): Promise<void> {
    setPending(true);
    try {
      const probe = await probeOllamaModel(choice.chat);
      setNotice(probeNotice(probe));
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="stack">
      <h2>Local models</h2>
      {report !== null ? (
        <p>{ollamaExplanation(report)}</p>
      ) : (
        <p>Checking Ollama…</p>
      )}
      {report !== null && report.reachable && report.models.length > 0
        ? roles.map((role) => (
            <label key={role.key} htmlFor={`local-${role.key}`}>
              {role.label}
              <select
                id={`local-${role.key}`}
                value={choice[role.key]}
                onChange={(event) => {
                  const value = event.target.value;
                  setChoice((current) => ({ ...current, [role.key]: value }));
                }}
              >
                <option value="">None</option>
                {modelsFor(report, role.key).map((model) => (
                  <option key={model.name} value={model.name}>
                    {model.name}
                  </option>
                ))}
              </select>
            </label>
          ))
        : null}
      <div className="row">
        <button type="button" disabled={pending} onClick={() => void refresh()}>
          Check again
        </button>
        {report !== null && report.models.length > 0 ? (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => void onSave()}
            >
              Save local models
            </button>
            <button
              type="button"
              disabled={pending || choice.chat.length === 0}
              onClick={() => void onProbe()}
            >
              Probe chat model
            </button>
          </>
        ) : null}
      </div>
      {notice.length > 0 ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function message(error: unknown): string {
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The local model check failed.";
}
