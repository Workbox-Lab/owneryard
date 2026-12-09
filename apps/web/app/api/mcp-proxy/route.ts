import { postProxy } from "../../../src/http";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Read-only MCP proxy. Write tool names are refused. */
export async function POST(request: Request): Promise<Response> {
  return postProxy(await getWebApp(), request);
}
