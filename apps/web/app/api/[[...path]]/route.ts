import { handleApi } from "@tallyhand/server-app";

import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Mounts the host-agnostic API, including `GET /api/health`. */
async function handle(request: Request): Promise<Response> {
  return handleApi(await getWebApp(), request);
}

export {
  handle as DELETE,
  handle as GET,
  handle as HEAD,
  handle as PATCH,
  handle as POST,
  handle as PUT,
};
