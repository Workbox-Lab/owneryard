import { describe, expect, it } from "vitest";

import { createApiClient } from "./api.js";

describe("ApiClient", () => {
  it("keeps a cookie session on the host origin", async () => {
    const seen: { url: string; credentials: RequestCredentials | undefined }[] =
      [];
    const api = createApiClient({
      auth: { type: "cookie" },
      fetch: (input, init) => {
        seen.push({ url: input, credentials: init?.credentials });
        return Promise.resolve(new Response(null, { status: 204 }));
      },
    });
    await api.session();
    expect(seen).toEqual([{ url: "/api/session", credentials: "include" }]);
  });

  it("prefixes a remote base URL and sends the bearer token", async () => {
    const seen: { url: string; authorization: string | null }[] = [];
    const api = createApiClient({
      baseUrl: "http://127.0.0.1:9/",
      auth: { type: "bearer", token: "local-token" },
      fetch: (input, init) => {
        seen.push({
          url: input,
          authorization: new Headers(init?.headers).get("authorization"),
        });
        return Promise.resolve(new Response("{}"));
      },
    });
    await api.health();
    await api.approveProposal("p 1", "hash");
    expect(seen).toEqual([
      {
        url: "http://127.0.0.1:9/api/health",
        authorization: "Bearer local-token",
      },
      {
        url: "http://127.0.0.1:9/api/proposals/p%201/approve",
        authorization: "Bearer local-token",
      },
    ]);
  });
});
