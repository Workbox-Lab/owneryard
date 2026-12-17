import { getReturn } from "../../../../../src/screens";
import { getWebApp } from "../../../../../src/singleton";

export const dynamic = "force-dynamic";

/** One VAT201 draft. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return getReturn(await getWebApp(), request, "VAT201", id);
}
