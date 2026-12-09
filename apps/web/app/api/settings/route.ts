import { getSettings, putSettings } from "../../../src/http";
import { getWebApp } from "../../../src/singleton";

export const dynamic = "force-dynamic";

/** Reads ledger, model, and team settings. */
export async function GET(request: Request): Promise<Response> {
  return getSettings(await getWebApp(), request);
}

/** Writes ledger, model, and team settings. */
export async function PUT(request: Request): Promise<Response> {
  return putSettings(await getWebApp(), request);
}
