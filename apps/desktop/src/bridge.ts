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

/** Records that the user asked for local mode. No sidecar is started. */
export function chooseLocal(): Promise<Connection> {
  return invoke<Connection>("choose_local");
}

/**
 * Re-checks health, grants that origin, and navigates the webview.
 * A failed health check returns an error and does not navigate.
 */
export function openServer(url: string, name: string): Promise<void> {
  return invoke("open_server", { url, name });
}
