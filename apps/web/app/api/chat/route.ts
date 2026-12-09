import type { AgentRequest } from "@tallyhand/agent";

import { postChat } from "../../../src/http";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

type LibraryModule = { tallyhandLibrary: AgentRequest["library"] };

/**
 * Loads the component library in Node.
 * A static import would pull React hooks into this route.
 */
async function loadLibrary(): Promise<AgentRequest["library"]> {
  const specifier = "@tallyhand/ui-library";
  const load = new Function("specifier", "return import(specifier)") as (
    name: string,
  ) => Promise<LibraryModule>;
  const loaded = await load(specifier);
  return loaded.tallyhandLibrary;
}

/** One chat turn for the signed-in user. */
export async function POST(request: Request): Promise<Response> {
  return postChat(await getWebApp(), request, await loadLibrary());
}
