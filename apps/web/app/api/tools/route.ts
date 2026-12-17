import { getTools } from "../../../src/screens";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Tool names visible to the signed-in role. */
export async function GET(request: Request): Promise<Response> {
  return getTools(await getWebApp(), request);
}
