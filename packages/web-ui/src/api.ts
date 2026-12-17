/**
 * How the host authenticates API calls.
 * Web and Connect send the cookie session. Local mode sends a bearer token.
 */
export type ApiAuth = { type: "cookie" } | { type: "bearer"; token: string };

export type ApiFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type ApiClientOptions = {
  /** Origin of the API. Empty means the page's own origin. */
  baseUrl?: string;
  auth?: ApiAuth;
  /** Replaces `fetch`. Tests pass a scripted function. */
  fetch?: ApiFetch;
};

/** The calls the screens make. Paths live here, not in the components. */
export type ApiClient = {
  session(): Promise<Response>;
  signOut(): Promise<Response>;
  sendChat(body: { thread_id: string; message: string }): Promise<Response>;
  listProposals(status: string): Promise<Response>;
  getProposal(id: string): Promise<Response>;
  approveProposal(
    id: string,
    previewHash: string | undefined,
  ): Promise<Response>;
  rejectProposal(id: string, reason: string): Promise<Response>;
  getSettings(): Promise<Response>;
  putSettings(body: unknown): Promise<Response>;
  sendOtp(email: string): Promise<Response>;
  signInWithOtp(email: string, otp: string): Promise<Response>;
  publicClient(clientId: string): Promise<Response>;
  submitConsent(body: {
    accept: boolean;
    oauth_query: string;
  }): Promise<Response>;
  listOAuthClients(): Promise<Response>;
  createOAuthClient(body: unknown): Promise<Response>;
  deleteOAuthClient(clientId: string): Promise<Response>;
  proxyTool(body: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<Response>;
  uploadSlip(body: {
    filename: string;
    mime: string;
    bytes_base64: string;
  }): Promise<Response>;
  importBank(body: { content: string; profile?: string }): Promise<Response>;
  taxCodes(): Promise<Response>;
  createVat201(body: unknown): Promise<Response>;
  createEmp201(body: unknown): Promise<Response>;
  health(): Promise<Response>;
};

/** Builds a client. The host chooses the base URL and the auth mode. */
export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const auth = options.auth ?? { type: "cookie" };
  const fetchImpl = options.fetch ?? fetch;
  const base = (options.baseUrl ?? "").replace(/\/$/, "");

  async function request(path: string, init?: RequestInit): Promise<Response> {
    const headers = new Headers(init?.headers);
    if (auth.type === "bearer") {
      headers.set("authorization", `Bearer ${auth.token}`);
    }
    return fetchImpl(`${base}${path}`, {
      ...init,
      headers,
      credentials: auth.type === "bearer" ? "omit" : "include",
    });
  }

  function postJson(path: string, body: unknown): Promise<Response> {
    return request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  return {
    session: () => request("/api/session"),
    signOut: () => request("/api/auth/sign-out", { method: "POST" }),
    sendChat: (body) => postJson("/api/chat", body),
    listProposals: (status) =>
      request(`/api/proposals?status=${encodeURIComponent(status)}`),
    getProposal: (id) => request(`/api/proposals/${encodeURIComponent(id)}`),
    approveProposal: (id, previewHash) =>
      postJson(`/api/proposals/${encodeURIComponent(id)}/approve`, {
        preview_hash: previewHash,
      }),
    rejectProposal: (id, reason) =>
      postJson(
        `/api/proposals/${encodeURIComponent(id)}/reject`,
        reason.length > 0 ? { reason } : {},
      ),
    getSettings: () => request("/api/settings"),
    putSettings: (body) =>
      request("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    sendOtp: (email) =>
      postJson("/api/auth/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      }),
    signInWithOtp: (email, otp) =>
      postJson("/api/auth/sign-in/email-otp", { email, otp }),
    publicClient: (clientId) =>
      request(
        `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
      ),
    submitConsent: (body) => postJson("/api/auth/oauth2/consent", body),
    listOAuthClients: () => request("/api/auth/oauth2/get-clients"),
    createOAuthClient: (body) =>
      postJson("/api/auth/oauth2/create-client", body),
    deleteOAuthClient: (clientId) =>
      postJson("/api/auth/oauth2/delete-client", { client_id: clientId }),
    proxyTool: (body) => postJson("/api/mcp-proxy", body),
    uploadSlip: (body) => postJson("/api/slips", body),
    importBank: (body) => postJson("/api/bank-imports", body),
    taxCodes: () => request("/api/tax-codes"),
    createVat201: (body) => postJson("/api/returns/vat201", body),
    createEmp201: (body) => postJson("/api/returns/emp201", body),
    health: () => request("/api/health"),
  };
}
