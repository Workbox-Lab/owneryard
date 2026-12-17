import { postEmp201 } from "../../../../src/screens";
import { getWebApp } from "../../../../src/singleton";

export const dynamic = "force-dynamic";

/** Draft an EMP201 from payroll totals. Nothing is filed. */
export async function POST(request: Request): Promise<Response> {
  return postEmp201(await getWebApp(), request);
}
