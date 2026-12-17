import { postVat201 } from "../../../../src/screens";
import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** Draft a VAT201. Nothing is filed. */
export async function POST(request: Request): Promise<Response> {
  return postVat201(await getWebApp(), request);
}
