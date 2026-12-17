import { getTaxCodes } from "../../../src/screens";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Tax codes on the ledger. */
export async function GET(request: Request): Promise<Response> {
  return getTaxCodes(await getWebApp(), request);
}
