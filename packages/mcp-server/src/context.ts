import type {
  AuditLogView,
  Caller,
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

/** What a tool may read. Write tools are a later milestone. */
export type CallerContext = {
  caller: Caller;
  businessId: string;
  profile: BusinessProfile;
  ledger: LedgerAdapter;
  pack: CountryPack;
  proposals: ProposalBook;
  audit: {
    read(businessId: string): AuditLogView;
  };
  now?: () => Date;
};
