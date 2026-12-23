/** What the shell does after the user picks a mode. */
export type NextStep = "picker" | "navigate" | "offline" | "local";

export type HealthReport = {
  ok: boolean;
  product: string;
  version: string;
  apiVersion: number;
  reason: string;
};

export type ServerProfile = {
  id: string;
  name: string;
  serverUrl: string;
};

export type CachedScreen = {
  name: string;
  text: string;
};

export type Connection = {
  mode: "unset" | "connect" | "local";
  activeProfileId: string | null;
  profiles: ServerProfile[];
  screens: CachedScreen[];
  allowedPattern: string | null;
};

/** Read-only offline presentation. Writes stay off. */
export type OfflineView = {
  notice: string;
  screens: CachedScreen[];
  approveDisabled: true;
  proposeDisabled: true;
};

export const OFFLINE_NOTICE =
  "offline. Approve and propose stay off until the server answers.";

/** Notice for a running loopback sidecar, or the supervisor error. */
export function localNotice(report: {
  running: boolean;
  url: string;
  error: string;
  ledgerMessage?: string;
}): string {
  const parts: string[] = [];
  if (report.error.trim().length > 0) {
    parts.push(report.error.trim());
  } else if (report.running && report.url.startsWith("http://127.0.0.1:")) {
    parts.push(`Local books are on ${report.url}.`);
  } else {
    parts.push("The local backend did not start.");
  }
  const ledger = report.ledgerMessage?.trim() ?? "";
  if (ledger.length > 0) {
    parts.push(ledger);
  }
  return parts.join(" ");
}

/**
 * Reads a `GET /api/health` body. Sign-in stays closed unless this is ok.
 * The wire field is `api_version`.
 */
export function parseHealth(status: number, body: unknown): HealthReport {
  if (status !== 200 || body === null || typeof body !== "object") {
    return failed("The server did not answer a health check");
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.product !== "string" ||
    record.product.trim().length === 0
  ) {
    return failed("The health check has no product");
  }
  if (
    typeof record.version !== "string" ||
    record.version.trim().length === 0
  ) {
    return failed("The health check has no version");
  }
  if (
    typeof record.api_version !== "number" ||
    !Number.isInteger(record.api_version)
  ) {
    return failed("The health check has no API version");
  }
  return {
    ok: true,
    product: record.product,
    version: record.version,
    apiVersion: record.api_version,
    reason: "",
  };
}

/** True only after a successful health check. The webview has not opened yet. */
export function mayOpenSignIn(health: HealthReport): boolean {
  return health.ok;
}

/** Origin of an absolute URL, or null when it is not http(s). */
export function originOf(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }
  return url.origin;
}

/**
 * Tauri remote capability pattern for one server.
 * The path wildcard does not cover a different host or port.
 */
export function remoteCapabilityPattern(serverUrl: string): string | null {
  const origin = originOf(serverUrl);
  if (origin === null) {
    return null;
  }
  return `${origin}/*`;
}

/** Whether a page URL is covered by a pattern from `remoteCapabilityPattern`. */
export function patternCovers(pattern: string, pageUrl: string): boolean {
  if (!pattern.endsWith("/*") || pattern.includes("*") === false) {
    return false;
  }
  const origin = pattern.slice(0, -2);
  if (origin.includes("*")) {
    return false;
  }
  return pageUrl === origin || pageUrl.startsWith(`${origin}/`);
}

/** Another origin is outside the pattern. */
export function originAllowed(pageUrl: string, serverUrl: string): boolean {
  const pattern = remoteCapabilityPattern(serverUrl);
  if (pattern === null) {
    return false;
  }
  return patternCovers(pattern, pageUrl);
}

/** Display name for a saved server. */
export function profileName(serverUrl: string, name: string): string {
  const trimmed = name.trim();
  if (trimmed.length > 0) {
    return trimmed.slice(0, 80);
  }
  const origin = originOf(serverUrl);
  if (origin === null) {
    return serverUrl.slice(0, 80);
  }
  return new URL(origin).host;
}

/** Replaces a profile with the same server origin. */
export function upsertProfile(
  profiles: ServerProfile[],
  profile: ServerProfile,
): ServerProfile[] {
  const origin = originOf(profile.serverUrl);
  const rest = profiles.filter((item) => {
    if (item.id === profile.id) {
      return false;
    }
    return origin === null || originOf(item.serverUrl) !== origin;
  });
  return [...rest, profile];
}

/** Cached screens, with approve and propose forced off. */
export function offlineView(screens: CachedScreen[]): OfflineView {
  return {
    notice: OFFLINE_NOTICE,
    screens,
    approveDisabled: true,
    proposeDisabled: true,
  };
}

/**
 * Decides an explicit choice from the picker.
 * A failed health check stays on the picker, even when a cache exists.
 */
export function nextStep(input: {
  requested: "connect" | "local";
  health: HealthReport | null;
  online: boolean;
}): NextStep {
  if (input.requested === "local") {
    return "local";
  }
  const healthy = input.health !== null && mayOpenSignIn(input.health);
  if (!healthy || !input.online) {
    return "picker";
  }
  return "navigate";
}

/**
 * Decides a later launch. The saved server is opened only when health
 * succeeds. Otherwise the cache is shown and writes stay off.
 */
export function launchStep(input: {
  health: HealthReport;
  online: boolean;
  hasCache: boolean;
}): "navigate" | "offline" | "picker" {
  if (mayOpenSignIn(input.health) && input.online) {
    return "navigate";
  }
  if (input.hasCache) {
    return "offline";
  }
  return "picker";
}

function failed(reason: string): HealthReport {
  return {
    ok: false,
    product: "",
    version: "",
    apiVersion: 0,
    reason,
  };
}
