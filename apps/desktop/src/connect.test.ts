import { describe, expect, it } from "vitest";

import {
  launchStep,
  mayOpenSignIn,
  localNotice,
  nextStep,
  offlineView,
  originAllowed,
  parseHealth,
  patternCovers,
  remoteCapabilityPattern,
  upsertProfile,
} from "./connect";

const healthy = {
  product: "Example",
  version: "0.0.0",
  api_version: 1,
};

describe("health before sign-in", () => {
  it("accepts the health body and allows sign-in", () => {
    const report = parseHealth(200, healthy);
    expect(report.ok).toBe(true);
    expect(report.apiVersion).toBe(1);
    expect(mayOpenSignIn(report)).toBe(true);
    expect(
      nextStep({
        requested: "connect",
        health: report,
        online: true,
      }),
    ).toBe("navigate");
  });

  it("does not open sign-in when health fails", () => {
    const report = parseHealth(500, { error: "down" });
    expect(mayOpenSignIn(report)).toBe(false);
    expect(
      nextStep({
        requested: "connect",
        health: report,
        online: true,
      }),
    ).toBe("picker");
  });

  it("rejects a health body without an API version", () => {
    const report = parseHealth(200, { product: "Example", version: "0.0.0" });
    expect(report.ok).toBe(false);
  });
});

describe("configured origin", () => {
  it("grants the server origin and denies another origin", () => {
    const pattern = remoteCapabilityPattern("http://127.0.0.1:3316/");
    expect(pattern).toBe("http://127.0.0.1:3316/*");
    expect(patternCovers(pattern ?? "", "http://127.0.0.1:3316/sign-in")).toBe(
      true,
    );
    expect(
      originAllowed("http://127.0.0.1:3316/inbox", "http://127.0.0.1:3316"),
    ).toBe(true);
    expect(originAllowed("http://127.0.0.1:9/", "http://127.0.0.1:3316")).toBe(
      false,
    );
    expect(
      originAllowed("https://127.0.0.1:3316/", "http://127.0.0.1:3316"),
    ).toBe(false);
    expect(
      originAllowed("http://evil.example/inbox", "http://127.0.0.1:3316"),
    ).toBe(false);
  });

  it("keeps one profile per server origin", () => {
    const profiles = upsertProfile(
      [
        {
          id: "old",
          name: "Old",
          serverUrl: "http://127.0.0.1:3316/sign-in",
        },
      ],
      { id: "new", name: "Office", serverUrl: "http://127.0.0.1:3316/" },
    );
    expect(profiles).toEqual([
      { id: "new", name: "Office", serverUrl: "http://127.0.0.1:3316/" },
    ]);
  });
});

describe("offline cache", () => {
  it("shows cached screens and disables approve and propose", () => {
    const view = offlineView([{ name: "Inbox", text: "pending invoice" }]);
    expect(view.notice.startsWith("offline")).toBe(true);
    expect(view.approveDisabled).toBe(true);
    expect(view.proposeDisabled).toBe(true);
    expect(view.screens[0]?.text).toBe("pending invoice");
    expect(
      nextStep({
        requested: "connect",
        health: parseHealth(503, null),
        online: true,
      }),
    ).toBe("picker");
    expect(
      launchStep({
        health: parseHealth(503, null),
        online: false,
        hasCache: true,
      }),
    ).toBe("offline");
  });
});

describe("local mode", () => {
  it("stays on this computer", () => {
    expect(
      nextStep({
        requested: "local",
        health: null,
        online: true,
      }),
    ).toBe("local");
  });

  it("shows the loopback URL or the log path", () => {
    expect(
      localNotice({
        running: true,
        url: "http://127.0.0.1:43123",
        error: "",
      }),
    ).toContain("http://127.0.0.1:43123");
    expect(
      localNotice({
        running: false,
        url: "",
        error: "The local backend stopped. Log: /tmp/sidecar.log",
      }),
    ).toContain("/tmp/sidecar.log");
  });

  it("says when Docker is missing and does not offer a file ledger", () => {
    const notice = localNotice({
      running: true,
      url: "http://127.0.0.1:43123",
      error: "",
      ledgerMessage:
        "Docker is not available, so the local ledger cannot start. Connect to a server. This computer does not switch to a file ledger.",
    });
    expect(notice).toContain("http://127.0.0.1:43123");
    expect(notice).toContain("Docker is not available");
    expect(notice.toLowerCase()).not.toContain("beancount");
  });
});
