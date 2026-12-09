import { southAfricanProfiles } from "@tallyhand/bank-import";
import {
  MemoryAuditLog,
  ProposalBook,
  type CountryPack,
  type ReturnKind,
  type Role,
} from "@tallyhand/core";
import { createMemoryLedger } from "@tallyhand/ledger";
import type { CallerContext } from "@tallyhand/mcp-server";

export type MemoryHostOptions = {
  orgName: string;
  currency: string;
  timezone: string;
  role: Role;
  channel: string;
};

/** A local read-only caller. The currency is an argument, never a default. */
export function memoryContext(options: MemoryHostOptions): CallerContext {
  const audit = new MemoryAuditLog();
  return {
    caller: { userId: "local", role: options.role, channel: options.channel },
    businessId: "local",
    profile: {
      name: options.orgName,
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: options.timezone,
    },
    ledger: createMemoryLedger({
      orgName: options.orgName,
      baseCurrency: options.currency,
    }),
    pack: emptyPack(options.currency),
    proposals: new ProposalBook({
      committer: {
        commit: () => Promise.reject(new Error("This host is read-only")),
      },
      audit,
      policy: () => ({
        writesPaused: false,
        staffApproveMaxMinor: 0n,
        twoPersonRule: false,
      }),
    }),
    audit,
    bankProfiles: southAfricanProfiles,
  };
}

/** Reads the process environment. Exits when the currency or role is unusable. */
export function memoryContextFromEnv(channel: string): CallerContext {
  const currency = process.env.LEDGER_CURRENCY?.trim().toUpperCase();
  if (currency === undefined || !/^[A-Z]{3}$/.test(currency)) {
    console.error("LEDGER_CURRENCY must be a 3-letter code");
    process.exit(1);
  }
  const orgName = process.env.ORG_NAME?.trim();
  return memoryContext({
    orgName: orgName === undefined || orgName.length === 0 ? "Books" : orgName,
    currency,
    timezone: process.env.BUSINESS_TIMEZONE?.trim() || "UTC",
    role: roleFromEnv(),
    channel,
  });
}

function roleFromEnv(): Role {
  const value = process.env.MCP_ROLE ?? "owner";
  switch (value) {
    case "owner":
    case "staff":
    case "accountant":
      return value;
    default:
      console.error("MCP_ROLE must be owner, staff, or accountant");
      return process.exit(1);
  }
}

function emptyPack(currency: string): CountryPack {
  return {
    code: "XX",
    currency,
    vatRates: () => [],
    taxCodes: () => [],
    ledgerAccounts: () => [],
    invoiceRules: () => [],
    returnDraft: (kind: ReturnKind) => {
      const error = new Error(`${kind} is not available`);
      error.name = "PackCapabilityError";
      throw error;
    },
    deadlines: () => [],
    format: {
      money: (minor) => minor.toString(),
      parseMoney: (input) => {
        if (!/^-?\d+$/.test(input.trim())) {
          throw new Error("Amount must be an integer number of minor units");
        }
        return BigInt(input.trim());
      },
    },
    bankProfiles: () => [],
  };
}
