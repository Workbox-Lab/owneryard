import { invoke } from "@tauri-apps/api/core";

import type { Connection, HealthReport } from "./connect";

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
