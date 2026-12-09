import { toNextJsHandler } from "better-auth/next-js";

import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** better-auth. Email codes and the organization plugin live here. */
async function handle(request: Request): Promise<Response> {
  const app = await getWebApp();
  const routes = toNextJsHandler(app.auth);
  switch (request.method) {
    case "GET":
      return routes.GET(request);
    case "POST":
      return routes.POST(request);
    default:
      return new Response(null, { status: 405 });
  }
}

export { handle as GET, handle as POST };
