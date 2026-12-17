import { activePack } from "./active-pack";
import { invoiceLlm, unconfiguredLlm } from "./models";
import { createWebApp, type WebApp } from "./runtime";

const KEY = "__tallyhandWebApp";

type Holder = typeof globalThis & { [KEY]?: Promise<WebApp> };

/** One shell per process. Route handlers share it. */
export function getWebApp(): Promise<WebApp> {
  const holder = globalThis as Holder;
  const existing = holder[KEY];
  if (existing !== undefined) {
    return existing;
  }
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (secret === undefined || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
  }
  const baseURL = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3314";
  const otpFile = process.env.WEB_OTP_FILE?.trim();
  const mcpResource = process.env.MCP_PUBLIC_URL?.trim();
  const created = createWebApp({
    baseURL,
    secret,
    llm:
      process.env.WEB_SCRIPTED_INVOICE === "1"
        ? invoiceLlm(activePack)
        : unconfiguredLlm(),
    ...(otpFile !== undefined && otpFile.length > 0 ? { otpFile } : {}),
    ...(mcpResource !== undefined && mcpResource.length > 0
      ? { mcpResource }
      : {}),
  });
  holder[KEY] = created;
  return created;
}
