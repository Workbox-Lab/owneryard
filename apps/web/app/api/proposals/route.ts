import { getProposals } from "../../../src/http";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Lists proposals for the inbox. */
export async function GET(request: Request): Promise<Response> {
  return getProposals(await getWebApp(), request);
}
