import type { JobDeps } from "./deps.js";

export type ExpiryInput = {
  businessId?: string;
};

export type ExpiryResult = {
  expiredIds: readonly string[];
};

/** Marks pending proposals past their expiry. This does not approve them. */
export async function expireProposals(
  input: ExpiryInput,
  deps: JobDeps,
): Promise<ExpiryResult> {
  const expiredIds: string[] = [];
  for (const entry of deps.books) {
    if (
      input.businessId !== undefined &&
      entry.businessId !== input.businessId
    ) {
      continue;
    }
    const ids = await entry.book.expireDue(entry.businessId);
    expiredIds.push(...ids);
  }
  return { expiredIds };
}
