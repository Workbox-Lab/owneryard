import { postApprove } from "../../../../../src/http";
import { getWebApp } from "../../../../../src/singleton";

export const dynamic = "force-dynamic";

/** Approves one proposal and posts it when the hash matches. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return postApprove(await getWebApp(), request, id);
}
