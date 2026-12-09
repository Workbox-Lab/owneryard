import type { CountryPack } from "@tallyhand/core";

import type { Database } from "./client.js";
import { createRepositories } from "./repositories.js";

export type SeedBusinessInput = {
  pack: Pick<CountryPack, "code" | "currency" | "taxCodes">;
  businessName: string;
  timezone: string;
  staffApproveMaxMinor: bigint;
  stepUpMinor: bigint;
  owner: {
    email: string;
    name: string;
  };
};

/**
 * Insert an owner, a business, and that pack's tax codes.
 * Rates and code strings come from the pack, not from this package.
 */
export async function seedBusiness(
  db: Database,
  input: SeedBusinessInput,
): Promise<{ businessId: string; userId: string }> {
  const repos = createRepositories(db);
  const owner = await repos.users.insert({
    email: input.owner.email,
    name: input.owner.name,
  });
  const business = await repos.businesses.insert({
    name: input.businessName,
    country: input.pack.code,
    currency: input.pack.currency,
    timezone: input.timezone,
    staffApproveMaxMinor: input.staffApproveMaxMinor,
    stepUpMinor: input.stepUpMinor,
  });
  await repos.memberships.insert({
    userId: owner.id,
    businessId: business.id,
    role: "owner",
  });
  for (const taxCode of input.pack.taxCodes()) {
    await repos.taxCodes.insert({
      businessId: business.id,
      code: taxCode.code,
      direction: taxCode.direction,
      rateBp: taxCode.rateBp,
      returnField: taxCode.returnField,
    });
  }
  return { businessId: business.id, userId: owner.id };
}
