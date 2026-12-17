import { postSlip } from "../../../src/screens";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Review a slip and propose the expense. */
export async function POST(request: Request): Promise<Response> {
  return postSlip(await getWebApp(), request);
}
