import { serve } from "@hono/node-server";

import { createWhatsAppHost } from "./app.js";

const appSecret = required("WHATSAPP_APP_SECRET");
const verifyToken = required("WHATSAPP_VERIFY_TOKEN");
const displayNumber = required("WHATSAPP_DISPLAY_NUMBER");
const sealKey = process.env.WHATSAPP_SEAL_KEY?.trim() || appSecret;

const host = createWhatsAppHost({
  appSecret,
  verifyToken,
  displayNumber,
  sealKey,
});
const port = Number(process.env.PORT ?? "8788");
const hostname = process.env.BIND_HOST?.trim() || "127.0.0.1";
serve({ fetch: host.app.fetch, hostname, port });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (value === undefined || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}
