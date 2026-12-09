import type { BankImportProfile } from "@tallyhand/bank-import";
import type {
  AuditDraft,
  AuditLogView,
  Caller,
  ChainedAuditEvent,
  CountryPack,
  ProposalBook,
} from "@tallyhand/core";
import type { LedgerAdapter } from "@tallyhand/ledger";

export type BusinessProfile = {
  name: string;
  vatNo: string | null;
  vatCategory: string | null;
  basis: "accrual" | "cash";
  timezone: string;
};

/** One caller's books. Write tools propose changes; approve is what posts them. */
export type CallerContext = {
  caller: Caller;
  businessId: string;
  profile: BusinessProfile;
  ledger: LedgerAdapter;
  pack: CountryPack;
  proposals: ProposalBook;
  audit: {
    read(businessId: string): AuditLogView;
    append(
      draft: AuditDraft,
      at: string,
    ): ChainedAuditEvent | Promise<ChainedAuditEvent>;
  };
  /** Layouts the caller wants recognised. Omitted means generic CSV and OFX only. */
  bankProfiles?: readonly BankImportProfile[];
  now?: () => Date;
};
