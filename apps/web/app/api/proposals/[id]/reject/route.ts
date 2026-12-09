import { postReject } from "../../../../../src/http";
import { getWebApp } from "../../../../../src/singleton";

export const dynamic = "force-dynamic";

/** Rejects one pending proposal. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return postReject(await getWebApp(), request, id);
}
