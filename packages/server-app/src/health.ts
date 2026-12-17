import { PRODUCT_NAME } from "@tallyhand/config/product";

/** API generation a desktop client can compare after it reads `/api/health`. */
export const API_VERSION = 1;

/**
 * Unauthenticated liveness. A Connect client calls this before it saves a
 * server URL. It does not read a session.
 */
export function getHealth(): Response {
  return Response.json({
    product: PRODUCT_NAME,
    version: "0.0.0",
    api_version: API_VERSION,
  });
}
