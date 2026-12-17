import { handlePublicMcp } from "@tallyhand/server-app";

import { getWebApp } from "../../src/singleton";

export const dynamic = "force-dynamic";

/** Public MCP resource. Unauthenticated calls get the OAuth challenge. */
async function handle(request: Request): Promise<Response> {
  const app = await getWebApp();
  return handlePublicMcp(app)(request);
}

export { handle as GET, handle as POST, handle as DELETE };
