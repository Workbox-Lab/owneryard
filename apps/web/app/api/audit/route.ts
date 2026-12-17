import { getAudit } from "../../../src/screens";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Audit events for the signed-in person. */
export async function GET(request: Request): Promise<Response> {
  return getAudit(await getWebApp(), request);
}
