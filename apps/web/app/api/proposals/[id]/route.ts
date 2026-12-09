import { getProposal } from "../../../../src/http";
import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** The canonical proposal preview. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return getProposal(await getWebApp(), request, id);
}
