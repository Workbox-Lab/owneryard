import {
  MemoryAuditLog,
  ProposalBook,
  type Caller,
  type CountryPack,
} from "@tallyhand/core";
import { LedgerError, type LedgerAdapter } from "@tallyhand/ledger";

export type LedgerSetupResult = {
  taxRateIds: readonly string[];
  accountIds: readonly string[];
};

/**
 * Creates the tax rates and accounts a country pack asks for.
 * Writes nothing when the ledger currency is not the pack currency.
 */
export async function applyLedgerSetup(
  ledger: LedgerAdapter,
  pack: CountryPack,
): Promise<LedgerSetupResult> {
  const health = await ledger.health();
  if (health.baseCurrency !== pack.currency) {
    throw new LedgerError(
      "INVALID",
      "Ledger currency does not match the country pack",
    );
  }
  const taxRateIds: string[] = [];
  for (const code of pack.taxCodes()) {
    const rate = await ledger.ensureTaxRate({
      name: code.name,
      code: code.code,
      rateBp: code.rateBp,
      direction: code.direction,
    });
    taxRateIds.push(rate.id);
  }
  const accountIds: string[] = [];
  for (const account of pack.ledgerAccounts()) {
    const created = await ledger.ensureAccount({
      name: account.name,
      code: account.code,
      type: account.type,
      currency: pack.currency,
      detailType: account.detailType,
    });
    accountIds.push(created.id);
  }
  return { taxRateIds, accountIds };
}

/**
 * A proposal whose approval is what creates the pack's tax rates and accounts.
 */
export async function createLedgerSetupProposal(input: {
  ledger: LedgerAdapter;
  pack: CountryPack;
  businessId: string;
  caller: Caller;
}): Promise<{ book: ProposalBook; proposalId: string; previewHash: string }> {
  const preview = {
    currency: input.pack.currency,
    taxCodes: input.pack.taxCodes().map((code) => code.code),
    accounts: input.pack.ledgerAccounts().map((account) => account.key),
  };
  const book = new ProposalBook({
    committer: {
      async commit(request) {
        await applyLedgerSetup(input.ledger, input.pack);
        return { ledgerRef: request.reference };
      },
    },
    audit: new MemoryAuditLog(),
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 0n,
      twoPersonRule: false,
    }),
  });
  const created = await book.create({
    businessId: input.businessId,
    caller: input.caller,
    kind: "ledger_setup",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: 0n,
  });
  return {
    book,
    proposalId: created.id,
    previewHash: created.previewHash,
  };
}
