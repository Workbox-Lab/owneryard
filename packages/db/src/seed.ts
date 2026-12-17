import type { CountryPack } from "@tallyhand/core";

import type { Database } from "./client.js";
import { createRepositories } from "./repositories.js";

export type SeedBusinessInput = {
  pack: Pick<CountryPack, "code" | "currency" | "taxCodes">;
  businessName: string;
  timezone: string;
  staffApproveMaxMinor: bigint;
  stepUpMinor: bigint;
  legalName?: string;
  vatNumber?: string;
  vatCategory?: string;
  owner: {
    email: string;
    name: string;
  };
};

type DemoPerson = {
  email: string;
  name: string;
};

/**
 * Invented signage shop used for demos and GIFs.
 * The people, the email addresses, and the tax number are not real.
 */
export const fictionalDemoBusiness = {
  businessName: "Thandi Signs",
  legalName: "Thandi Signs (Pty) Ltd",
  vatNumber: "DEMO-NOT-A-VAT-NUMBER",
  vatCategory: "B",
  timezone: "Africa/Johannesburg",
  staffApproveMaxMinor: 500_000n,
  stepUpMinor: 5_000_000n,
  owner: { email: "thandi@example.com", name: "Thandi Nkosi" },
  staff: { email: "sipho@example.com", name: "Sipho Dlamini" },
  accountant: { email: "books@example.com", name: "Amahle Khumalo" },
} as const;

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
    legalName: input.legalName,
    vatNumber: input.vatNumber,
    vatCategory: input.vatCategory,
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

/**
 * Insert the fictional demo business, its owner, a staff member, and an
 * accountant. A second call keeps the same business and fills any missing
 * membership. It does not insert customers, invoices, or bank lines.
 */
export async function seedDemoBusiness(
  db: Database,
  pack: Pick<CountryPack, "code" | "currency" | "taxCodes">,
): Promise<{ businessId: string; userId: string; created: boolean }> {
  const spec = fictionalDemoBusiness;
  const repos = createRepositories(db);
  const existing = await repos.users.getByEmail(spec.owner.email);
  if (existing !== null) {
    const memberships = await repos.memberships.listForUser(existing.id);
    const owned = memberships.find((row) => row.role === "owner");
    if (owned === undefined) {
      throw new Error("Demo owner exists without an owner membership");
    }
    const business = await repos.businesses.getById(owned.businessId);
    if (business?.name !== spec.businessName) {
      throw new Error("Demo owner email is already used by another business");
    }
    await ensureMember(db, spec.staff, owned.businessId, "staff");
    await ensureMember(db, spec.accountant, owned.businessId, "accountant");
    return {
      businessId: owned.businessId,
      userId: existing.id,
      created: false,
    };
  }
  const seeded = await seedBusiness(db, {
    pack,
    businessName: spec.businessName,
    legalName: spec.legalName,
    vatNumber: spec.vatNumber,
    vatCategory: spec.vatCategory,
    timezone: spec.timezone,
    staffApproveMaxMinor: spec.staffApproveMaxMinor,
    stepUpMinor: spec.stepUpMinor,
    owner: spec.owner,
  });
  await ensureMember(db, spec.staff, seeded.businessId, "staff");
  await ensureMember(db, spec.accountant, seeded.businessId, "accountant");
  return { ...seeded, created: true };
}

async function ensureMember(
  db: Database,
  person: DemoPerson,
  businessId: string,
  role: "staff" | "accountant",
): Promise<void> {
  const repos = createRepositories(db);
  const existing = await repos.users.getByEmail(person.email);
  const user =
    existing ??
    (await repos.users.insert({ email: person.email, name: person.name }));
  const membership = await repos.memberships.get(user.id, businessId);
  if (membership === null) {
    await repos.memberships.insert({
      userId: user.id,
      businessId,
      role,
    });
    return;
  }
  if (membership.role !== role) {
    throw new Error(`Demo member ${person.email} already has another role`);
  }
}
