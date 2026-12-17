import { createHash, randomBytes } from "node:crypto";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";

import { putSettings } from "./http.js";
import { unconfiguredLlm } from "./models.js";
import {
  handleProtectedResourceMetadata,
  handlePublicMcp,
} from "./public-mcp.js";
import { createWebApp, signInWithOtp, type WebApp } from "./runtime.js";

const BASE = "http://127.0.0.1:3314";
const SECRET = "test-secret-test-secret-test-secret";
const EMAIL = "owner@example.com";
const CLIENT_ID = "https://client.example/oauth.json";
const REDIRECT = "https://client.example/callback";

describe("public MCP OAuth", () => {
  it("challenges /mcp and lists the authorization server", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
      mcpResource: `${BASE}/mcp`,
      rateLimit: { enabled: false },
    });
    const gate = handlePublicMcp(app);
    const denied = await gate(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      }),
    );
    expect(denied.status).toBe(401);
    const challenge = denied.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain("resource_metadata=");
    expect(challenge).toContain(
      `${BASE}/.well-known/oauth-protected-resource/mcp`,
    );

    const metadata = await handleProtectedResourceMetadata(
      app,
      new Request(`${BASE}/.well-known/oauth-protected-resource`),
    );
    expect(metadata.status).toBe(200);
    const document = (await metadata.json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(document.resource).toBe(`${BASE}/mcp`);
    expect(document.authorization_servers).toContain(`${BASE}/api/auth`);

    const aliased = await handleProtectedResourceMetadata(
      app,
      new Request(`${BASE}/.well-known/oauth-protected-resource/mcp`),
    );
    expect(aliased.status).toBe(200);
    const alias = (await aliased.json()) as { authorization_servers: string[] };
    expect(alias.authorization_servers).toContain(`${BASE}/api/auth`);
  });

  it("issues a PKCE S256 token for MCP_PUBLIC_URL and hides approve until enabled", async () => {
    const resource = `${BASE}/mcp`;
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
      mcpResource: resource,
      fetchClientMetadata: scriptedCimd,
      rateLimit: { enabled: false },
    });
    const cookie = await signInWithOtp(app, EMAIL);

    const plain = pkce();
    const rejected = await authorize(app, cookie, {
      ...authQuery(resource, plain.challenge),
      code_challenge_method: "plain",
    });
    expect(rejected.status).toBeGreaterThanOrEqual(300);
    expect(rejected.status).toBeLessThan(400);
    const plainLocation = rejected.headers.get("location") ?? "";
    expect(plainLocation).toContain("invalid_request");

    const { verifier, challenge } = pkce();
    const started = await authorize(
      app,
      cookie,
      authQuery(resource, challenge),
    );
    expect(started.status).toBeGreaterThanOrEqual(300);
    expect(started.status).toBeLessThan(400);
    const consentUrl = new URL(started.headers.get("location") ?? "", BASE);
    expect(consentUrl.pathname).toBe("/consent");

    const consented = await app.auth.handler(
      new Request(new URL("/api/auth/oauth2/consent", BASE), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: BASE,
        },
        body: JSON.stringify({
          accept: true,
          oauth_query: consentUrl.search.startsWith("?")
            ? consentUrl.search.slice(1)
            : consentUrl.search,
        }),
      }),
    );
    expect(consented.ok).toBe(true);
    const consentBody = (await consented.json()) as { url: string };
    const callback = new URL(consentBody.url);
    const code = callback.searchParams.get("code");
    expect(code).toEqual(expect.any(String));

    const tokenResponse = await app.auth.handler(
      new Request(new URL("/api/auth/oauth2/token", BASE), {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: BASE,
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: code ?? "",
          redirect_uri: REDIRECT,
          client_id: CLIENT_ID,
          code_verifier: verifier,
          resource,
        }),
      }),
    );
    expect(tokenResponse.ok).toBe(true);
    const tokenBody = (await tokenResponse.json()) as { access_token: string };
    expect(audiences(tokenBody.access_token)).toContain(resource);

    const hidden = await toolNames(app, tokenBody.access_token);
    expect(hidden).not.toContain("approve_proposal");
    expect(hidden).toContain("get_business_profile");

    const enabled = await putSettings(
      app,
      new Request(new URL("/api/settings", BASE), {
        method: "PUT",
        headers: { "content-type": "application/json", cookie, origin: BASE },
        body: JSON.stringify({ agent_approval_mode: "mcp_app" }),
      }),
    );
    expect(enabled.status).toBe(200);
    const listed = await toolNames(app, tokenBody.access_token);
    expect(listed).toContain("approve_proposal");

    await putSettings(
      app,
      new Request(new URL("/api/settings", BASE), {
        method: "PUT",
        headers: { "content-type": "application/json", cookie, origin: BASE },
        body: JSON.stringify({ agent_approval_mode: "out_of_band" }),
      }),
    );
    const hiddenAgain = await toolNames(app, tokenBody.access_token);
    expect(hiddenAgain).not.toContain("approve_proposal");

    await putSettings(
      app,
      new Request(new URL("/api/settings", BASE), {
        method: "PUT",
        headers: { "content-type": "application/json", cookie, origin: BASE },
        body: JSON.stringify({ agent_approval_mode: "elicitation" }),
      }),
    );
    const elicited = await toolNames(app, tokenBody.access_token);
    expect(elicited).toContain("approve_proposal");
  });

  it("creates and deletes a public OAuth client", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
      rateLimit: { enabled: false },
    });
    const cookie = await signInWithOtp(app, EMAIL);
    const created = await app.auth.handler(
      new Request(new URL("/api/auth/oauth2/create-client", BASE), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: BASE,
        },
        body: JSON.stringify({
          client_name: "Desk",
          redirect_uris: [REDIRECT],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    expect(created.status).toBe(201);
    const client = (await created.json()) as { client_id: string };
    expect(client.client_id.length).toBeGreaterThan(0);

    const listed = await app.auth.handler(
      new Request(new URL("/api/auth/oauth2/get-clients", BASE), {
        headers: { cookie, origin: BASE },
      }),
    );
    expect(listed.ok).toBe(true);
    const clients = (await listed.json()) as { client_id: string }[];
    expect(clients.some((item) => item.client_id === client.client_id)).toBe(
      true,
    );

    const deleted = await app.auth.handler(
      new Request(new URL("/api/auth/oauth2/delete-client", BASE), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: BASE,
        },
        body: JSON.stringify({ client_id: client.client_id }),
      }),
    );
    expect(deleted.ok).toBe(true);
  });
});

function scriptedCimd(input: RequestInfo | URL): Promise<Response> {
  const url = input instanceof Request ? input.url : input.toString();
  if (url !== CLIENT_ID) {
    return Promise.resolve(new Response("missing", { status: 404 }));
  }
  return Promise.resolve(
    Response.json({
      client_id: CLIENT_ID,
      client_name: "Scripted agent",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    }),
  );
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function authQuery(
  resource: string,
  challenge: string,
): Record<string, string> {
  return {
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource,
    scope: "openid profile email",
    state: "state-1",
  };
}

async function authorize(
  app: WebApp,
  cookie: string,
  query: Record<string, string>,
): Promise<Response> {
  const url = new URL("/api/auth/oauth2/authorize", app.baseURL);
  url.search = new URLSearchParams(query).toString();
  return app.auth.handler(
    new Request(url, { headers: { cookie, origin: app.baseURL } }),
  );
}

function audiences(token: string): string[] {
  const payload = token.split(".")[1] ?? "";
  const json = Buffer.from(payload, "base64url").toString("utf8");
  const claims = JSON.parse(json) as { aud?: unknown };
  if (typeof claims.aud === "string") {
    return [claims.aud];
  }
  if (Array.isArray(claims.aud)) {
    return claims.aud.filter(
      (item): item is string => typeof item === "string",
    );
  }
  return [];
}

async function toolNames(app: WebApp, token: string): Promise<string[]> {
  const gate = handlePublicMcp(app);
  const transport = new StreamableHTTPClientTransport(
    new URL(app.mcpResource),
    {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("authorization", `Bearer ${token}`);
        return gate(new Request(input, { ...init, headers }));
      },
    },
  );
  const client = new Client({ name: "public-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const listed = await client.listTools();
    return listed.tools.map((tool) => tool.name);
  } finally {
    await client.close();
  }
}
