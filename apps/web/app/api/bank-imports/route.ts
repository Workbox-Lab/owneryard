import { postBankImport } from "../../../src/screens";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Review a bank statement import. */
export async function POST(request: Request): Promise<Response> {
  return postBankImport(await getWebApp(), request);
}
