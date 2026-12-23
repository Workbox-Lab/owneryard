import { startLocalBackend } from "./server.js";

/**
 * Process entry for the desktop sidecar. The token stays in the environment
 * and is not written to the log line.
 */
async function main(): Promise<void> {
  const host = process.env.LOCAL_HOST ?? "127.0.0.1";
  const port = Number(process.env.LOCAL_PORT ?? "0");
  const token = process.env.LOCAL_TOKEN ?? "";
  const dataDir = process.env.LOCAL_DATA_DIR ?? "";
  if (token.length === 0 || dataDir.length === 0 || !Number.isInteger(port)) {
    console.error("LOCAL_TOKEN and LOCAL_DATA_DIR are required");
    process.exit(1);
  }
  const baseUrl = process.env.BIGCAPITAL_BASE_URL?.trim() ?? "";
  const apiKey = process.env.BIGCAPITAL_API_KEY?.trim() ?? "";
  const ledger = baseUrl.length > 0 ? { baseUrl, apiKey } : null;
  const server = await startLocalBackend({
    host,
    port,
    token,
    dataDir,
    ledger,
  });
  console.error(`listening ${server.url}`);
  const shutdown = (): void => {
    void server.close().then(() => {
      process.exit(0);
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "The local backend failed";
  console.error(message);
  process.exit(1);
});
