import { getDocument } from "../../../../src/screens";
import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** Slip fields for SlipViewer. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return getDocument(await getWebApp(), request, id);
}
