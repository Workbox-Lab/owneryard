import { PRODUCT_NAME } from "@tallyhand/config/product";
import { describe, expect, it } from "vitest";

import { handleApi } from "./dispatch.js";
import { API_VERSION, getHealth } from "./health.js";
import { unconfiguredLlm } from "./models.js";
import { createWebApp } from "./runtime.js";

describe("GET /api/health", () => {
  it("answers without a session", async () => {
    const direct = await getHealth().json();
    expect(direct).toEqual({
      product: PRODUCT_NAME,
      version: "0.0.0",
      api_version: API_VERSION,
    });
    const app = await createWebApp({
      baseURL: "http://127.0.0.1:3314",
      secret: "test-secret-test-secret-test-secret",
      llm: unconfiguredLlm(),
      rateLimit: { enabled: false },
    });
    const response = await handleApi(
      app,
      new Request("http://127.0.0.1:3314/api/health"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(direct);
    const denied = await handleApi(
      app,
      new Request("http://127.0.0.1:3314/api/health", { method: "POST" }),
    );
    expect(denied.status).toBe(405);
    const missing = await handleApi(
      app,
      new Request("http://127.0.0.1:3314/api/missing"),
    );
    expect(missing.status).toBe(404);
  });
});
