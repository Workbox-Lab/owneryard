import { handleProtectedResourceMetadata } from "../../../../src/public-mcp";
import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** RFC 9728 protected-resource metadata, including the authorization server. */
export async function GET(request: Request): Promise<Response> {
  return handleProtectedResourceMetadata(await getWebApp(), request);
}

/** Same document, without a body. */
export async function HEAD(request: Request): Promise<Response> {
  return handleProtectedResourceMetadata(await getWebApp(), request);
}
