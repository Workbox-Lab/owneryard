import { writeFile } from "node:fs/promises";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { southAfricanProfiles } from "@tallyhand/bank-import";
import { PRODUCT_NAME } from "@tallyhand/config/product";
import {
  MemoryAuditLog,
  ProposalBook,
  type Caller,
  type Role,
} from "@tallyhand/core";
import { createMemoryLedger } from "@tallyhand/ledger";
import type { Llm } from "@tallyhand/llm";
import { buildServer, type CallerContext } from "@tallyhand/mcp-server";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins";
import { organization } from "better-auth/plugins/organization";

import { activePack } from "./active-pack.js";
import { invoiceCommitter } from "./commit.js";
import { formatMoney } from "./format-money.js";
import type { StoredReturn, StoredSlip } from "./stores.js";

const DEMO_CUSTOMER = "Acme (Pty) Ltd";

export type TeamRole = Role;

export type ModelFields = {
  provider: "openai-compatible" | "anthropic" | "ollama";
  baseUrl: string;
  model: string;
};

export type TeamMember = {
  email: string;
  role: TeamRole;
};

export type SettingsState = {
  ledgerBaseUrl: string;
  ledgerApiKey: string;
  chat: ModelFields;
  vision: ModelFields;
  team: TeamMember[];
};

export type AgentApprovalMode = "out_of_band" | "elicitation" | "mcp_app";

export type PublicSettings = {
  ledger: { baseUrl: string; apiKeyLast4: string | null };
  models: { chat: ModelFields; vision: ModelFields };
  team: TeamMember[];
  agentApprovalMode: AgentApprovalMode;
};

export type SessionUser = {
  id: string;
  email: string;
};

export type WebBooks = {
  expenseAccountId: string;
  bankAccountId: string;
};

export type WebApp = {
  baseURL: string;
  auth: ReturnType<typeof createAuth>;
  mailbox: Map<string, string>;
  ctx: CallerContext;
  llm: Llm;
  client: Client;
  settings: SettingsState;
  formatMoney: (minor: bigint) => string;
  documents: Map<string, StoredSlip>;
  returns: Map<string, StoredReturn>;
  books: WebBooks;
  mcpResource: string;
  agentApprovalMode: AgentApprovalMode;
};

export type WebOptions = {
  baseURL: string;
  secret: string;
  llm: Llm;
  otpFile?: string;
  /** Audience for public MCP access tokens. Defaults to `{baseURL}/mcp`. */
  mcpResource?: string;
  /** Replaces the CIMD network fetch. Tests pass a scripted document. */
  fetchClientMetadata?: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
  /** Overrides the default request rate limit. Tests turn it off. */
  rateLimit?: { enabled: boolean };
};

function createAuth(options: WebOptions, mailbox: Map<string, string>) {
  return betterAuth({
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: [options.baseURL],
    ...(options.rateLimit !== undefined
      ? { rateLimit: options.rateLimit }
      : {}),
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      organization: [],
      member: [],
      invitation: [],
      jwks: [],
      oauthClient: [],
      oauthAccessToken: [],
      oauthRefreshToken: [],
      oauthConsent: [],
      oauthResource: [],
      oauthClientResource: [],
      oauthClientAssertion: [],
    }),
    disabledPaths: ["/token"],
    plugins: [
      emailOTP({
        rateLimit: { window: 60, max: 30 },
        async sendVerificationOTP({ email, otp }) {
          mailbox.set(email, otp);
          if (options.otpFile !== undefined && options.otpFile.length > 0) {
            await writeFile(
              options.otpFile,
              JSON.stringify({ email, otp }),
              "utf8",
            );
          }
        },
      }),
      organization(),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource: mcpResource(options),
        scopes: ["openid", "profile", "email", "offline_access"],
      }),
      cimd({
        fetchClientMetadataResource:
          options.fetchClientMetadata ?? fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

function mcpResource(options: WebOptions): string {
  if (options.mcpResource !== undefined) {
    return options.mcpResource;
  }
  return new URL("/mcp", options.baseURL).href;
}

/** In-memory books, auth, and one MCP client. Tests construct their own. */
export async function createWebApp(options: WebOptions): Promise<WebApp> {
  const ledger = createMemoryLedger({
    orgName: "Books",
    baseCurrency: activePack.currency,
  });
  for (const code of activePack.taxCodes()) {
    await ledger.ensureTaxRate({
      name: code.name,
      code: code.code,
      rateBp: code.rateBp,
      direction: code.direction,
    });
  }
  await ledger.createCustomer({ name: DEMO_CUSTOMER }, "seed-customer");
  const expenseAccount = await ledger.ensureAccount({
    name: "Expenses",
    code: "5000",
    type: "expense",
    currency: activePack.currency,
  });
  const bankAccount = await ledger.ensureAccount({
    name: "Bank",
    code: "1000",
    type: "asset",
    currency: activePack.currency,
  });
  const documents = new Map<string, StoredSlip>();
  const audit = new MemoryAuditLog();
  const ctx: CallerContext = {
    caller: { userId: "pending", role: "owner", channel: "web" },
    businessId: "web",
    profile: {
      name: "Books",
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: "UTC",
    },
    ledger,
    pack: activePack,
    proposals: new ProposalBook({
      committer: invoiceCommitter(ledger, activePack, documents),
      audit,
      policy: () => ({
        writesPaused: false,
        staffApproveMaxMinor: 0n,
        twoPersonRule: false,
      }),
    }),
    audit,
    bankProfiles: southAfricanProfiles,
  };
  const handler = createMcpHandler(() => buildServer(ctx));
  const client = new Client({ name: PRODUCT_NAME, version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), {
      fetch: (input, init) => handler.fetch(new Request(input, init)),
    }),
  );
  const mailbox = new Map<string, string>();
  const auth = createAuth(options, mailbox);
  return {
    baseURL: options.baseURL,
    auth,
    mailbox,
    ctx,
    llm: options.llm,
    client,
    settings: {
      ledgerBaseUrl: "",
      ledgerApiKey: "",
      chat: { provider: "openai-compatible", baseUrl: "", model: "" },
      vision: { provider: "openai-compatible", baseUrl: "", model: "" },
      team: [],
    },
    formatMoney,
    documents,
    returns: new Map(),
    books: {
      expenseAccountId: expenseAccount.id,
      bankAccountId: bankAccount.id,
    },
    mcpResource: mcpResource(options),
    agentApprovalMode: "out_of_band",
  };
}

/** Signs in through the email code and returns the Cookie header value. */
export async function signInWithOtp(
  app: WebApp,
  email: string,
): Promise<string> {
  const sent = await app.auth.handler(
    authRequest(app, "/api/auth/email-otp/send-verification-otp", {
      email,
      type: "sign-in",
    }),
  );
  if (!sent.ok) {
    throw new Error(await sent.text());
  }
  const otp = app.mailbox.get(email);
  if (otp === undefined) {
    throw new Error("The email code was not captured");
  }
  const signed = await app.auth.handler(
    authRequest(app, "/api/auth/sign-in/email-otp", { email, otp }),
  );
  if (!signed.ok) {
    throw new Error(await signed.text());
  }
  return cookieHeader(signed);
}

/** The signed-in user, when the session cookie is valid. */
export async function readSession(
  app: WebApp,
  request: Request,
): Promise<SessionUser | undefined> {
  const result = await app.auth.api.getSession({ headers: request.headers });
  if (result === null) {
    return undefined;
  }
  const user = result.user;
  if (typeof user.id !== "string" || typeof user.email !== "string") {
    return undefined;
  }
  return { id: user.id, email: user.email };
}

/**
 * The first person to sign in is the owner. A member already on the team
 * keeps the role from Settings.
 */
export function ensureOwner(app: WebApp, user: SessionUser): void {
  if (app.settings.team.some((member) => member.email === user.email)) {
    return;
  }
  if (app.settings.team.some((member) => member.role === "owner")) {
    return;
  }
  app.settings.team.unshift({ email: user.email, role: "owner" });
}

/** Binds the MCP caller to the signed-in person's team role. */
export function bindCaller(app: WebApp, user: SessionUser): Caller {
  const member = app.settings.team.find((item) => item.email === user.email);
  const caller: Caller = {
    userId: user.id,
    role: member?.role ?? "owner",
    channel: "web",
  };
  app.ctx.caller = caller;
  return caller;
}

/** Settings the browser may see. The ledger key is not included. */
export function publicSettings(app: WebApp): PublicSettings {
  return {
    ledger: {
      baseUrl: app.settings.ledgerBaseUrl,
      apiKeyLast4: last4(app.settings.ledgerApiKey),
    },
    models: {
      chat: { ...app.settings.chat },
      vision: { ...app.settings.vision },
    },
    team: app.settings.team.map((member) => ({ ...member })),
    agentApprovalMode: app.agentApprovalMode,
  };
}

function last4(value: string): string | null {
  if (value.length < 4) {
    return null;
  }
  return value.slice(-4);
}

function authRequest(app: WebApp, path: string, body: unknown): Request {
  return new Request(new URL(path, app.baseURL), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: app.baseURL,
    },
    body: JSON.stringify(body),
  });
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((item) => item.split(";")[0] ?? "")
    .filter((item) => item.length > 0)
    .join("; ");
}
