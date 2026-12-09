import { ProposalError } from "@tallyhand/core";
import { LedgerError } from "@tallyhand/ledger";

export type ToolErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VALIDATION"
  | "DUPLICATE_SUSPECTED"
  | "LEDGER_UNAVAILABLE"
  | "PERIOD_LOCKED"
  | "CONFIG_MISSING";

export type ToolCallResult = {
  content: { type: "text"; text: string }[];
  structuredContent: Record<string, unknown>;
  isError?: boolean;
};

export function ok(
  text: string,
  structuredContent: Record<string, unknown>,
): ToolCallResult {
  return {
    content: [{ type: "text", text }],
    structuredContent,
  };
}

export function fail(code: ToolErrorCode, message: string): ToolCallResult {
  return {
    isError: true,
    content: [{ type: "text", text: `${code}: ${message}` }],
    structuredContent: { code, message },
  };
}

export function fromThrown(error: unknown): ToolCallResult {
  if (error instanceof LedgerError) {
    switch (error.code) {
      case "NOT_FOUND":
        return fail("NOT_FOUND", error.message);
      case "LOCKED":
        return fail("PERIOD_LOCKED", error.message);
      case "INVALID":
      case "CONFLICT":
        return fail("VALIDATION", error.message);
      default: {
        const unexpected: never = error.code;
        return fail("VALIDATION", String(unexpected));
      }
    }
  }
  if (error instanceof ProposalError) {
    switch (error.code) {
      case "NOT_FOUND":
        return fail("NOT_FOUND", error.message);
      case "FORBIDDEN":
        return fail("FORBIDDEN", error.message);
      case "CONFLICT":
      case "NOT_PENDING":
      case "NESTED":
        return fail("VALIDATION", error.message);
      default: {
        const unexpected: never = error.code;
        return fail("VALIDATION", String(unexpected));
      }
    }
  }
  if (error instanceof Error && error.name === "PackCapabilityError") {
    return fail("CONFIG_MISSING", error.message);
  }
  const message = error instanceof Error ? error.message : "Tool failed";
  return fail("VALIDATION", message);
}

export function cents(minor: bigint): number {
  if (
    minor > BigInt(Number.MAX_SAFE_INTEGER) ||
    minor < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new Error("Amount does not fit a JSON integer");
  }
  return Number(minor);
}
