import { getSessionInfo } from "../../../src/http";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** The signed-in person, or 401. */
export async function GET(request: Request): Promise<Response> {
  return getSessionInfo(await getWebApp(), request);
}
