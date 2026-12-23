import { invoke } from "@tauri-apps/api/core";

import type { Connection, HealthReport } from "./connect";
import type { LocalModels, OllamaReport, ProbeReport } from "./ollama";

/** Asks the shell to call `GET /api/health`. The webview stays put. */
export function checkHealth(url: string): Promise<HealthReport> {
  return invoke<HealthReport>("check_health", { url });
}

/** Saved mode, profiles, and the last read-only screens. */
export function loadConnection(): Promise<Connection> {
  return invoke<Connection>("load_connection");
}

/** Records that the user asked for local mode. */
export function chooseLocal(): Promise<Connection> {
  return invoke<Connection>("choose_local");
}

export type LocalReport = {
  running: boolean;
  url: string;
  logPath: string;
  error: string;
  ledgerMessage: string;
};

/**
 * Starts the loopback sidecar and stops it when the shell quits.
 * The token stays in the shell. This report does not include it.
 */
export function startLocal(): Promise<LocalReport> {
  return invoke<LocalReport>("start_local");
}

export type LocalProposal = {
  id: string;
  status: string;
  previewHash: string;
  formatted: string;
  kind: string;
  ledgerRef: string | null;
};

export type LocalAudit = {
  chainValid: boolean;
  kinds: string[];
};

/** Lists proposals stored by the loopback backend. */
export function localListProposals(): Promise<LocalProposal[]> {
  return invoke<LocalProposal[]>("local_list_proposals");
}

/** Creates a local proposal. Nothing is posted to an external ledger. */
export function localCreateProposal(
  kind: string,
  totalMinor: number,
): Promise<LocalProposal> {
  return invoke<LocalProposal>("local_create_proposal", { kind, totalMinor });
}

/** Approves a local proposal with the stored preview hash. */
export function localApproveProposal(
  id: string,
  previewHash: string,
): Promise<LocalProposal> {
  return invoke<LocalProposal>("local_approve_proposal", { id, previewHash });
}

/** Reads the local audit chain. */
export function localReadAudit(): Promise<LocalAudit> {
  return invoke<LocalAudit>("local_read_audit");
}

/** Asks loopback Ollama for its version and installed models. */
export function detectOllama(): Promise<OllamaReport> {
  return invoke<OllamaReport>("detect_ollama");
}

/** Saved local routes, filled from installed models when a role is empty. */
export function loadLocalModels(): Promise<LocalModels> {
  return invoke<LocalModels>("load_local_models");
}

/** Saves local routes. A name that is not installed is refused. */
export function saveLocalModels(choice: LocalModels): Promise<LocalModels> {
  return invoke<LocalModels>("save_local_models", { choice });
}

/** Reads capabilities for one installed model. Does not download it. */
export function probeOllamaModel(model: string): Promise<ProbeReport> {
  return invoke<ProbeReport>("probe_ollama_model", { model });
}

export type UpdateReport = {
  available: boolean;
  version: string;
  message: string;
};

/** Checks the selected update channel. Missing keys or feeds install nothing. */
export function checkUpdate(): Promise<UpdateReport> {
  return invoke<UpdateReport>("check_update");
}

/** Installs a signed update after idle and backup checks. */
export function installUpdate(): Promise<UpdateReport> {
  return invoke<UpdateReport>("install_update");
}

export function loadUpdateChannel(): Promise<string> {
  return invoke<string>("load_update_channel");
}

export function saveUpdateChannel(channel: string): Promise<string> {
  return invoke<string>("save_update_channel", { channel });
}

/**
 * Re-checks health, grants that origin, and navigates the webview.
 * A failed health check returns an error and does not navigate.
 */
export function openServer(url: string, name: string): Promise<void> {
  return invoke("open_server", { url, name });
}

export interface SecretsStatus {
  kind: "secret-service" | "file";
  locked: boolean;
}

/** Which store is active, and whether the file store still needs a passphrase. */
export function secretsStatus(): Promise<SecretsStatus> {
  return invoke<SecretsStatus>("secrets_status");
}

/** Unlocks the passphrase file and creates the master key if it is missing. */
export function secretsUnlock(passphrase: string): Promise<void> {
  return invoke("secrets_unlock", { passphrase });
}

/** Reads one named secret. There is no command that lists names. */
export function secretsGet(name: string): Promise<string> {
  return invoke<string>("secrets_get", { name });
}

/** Saves one named secret. */
export function secretsSet(name: string, secret: string): Promise<void> {
  return invoke("secrets_set", { name, secret });
}

/** Deletes one named secret. */
export function secretsDelete(name: string): Promise<void> {
  return invoke("secrets_delete", { name });
}

/**
 * Checks health, then opens the system browser.
 * The window stays put until the callback returns.
 */
export function beginBrowserSignIn(url: string, name: string): Promise<void> {
  return invoke("begin_browser_sign_in", { url, name });
}
