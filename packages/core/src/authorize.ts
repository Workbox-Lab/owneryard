export type Role = "owner" | "staff" | "accountant";

export type Caller = {
  userId: string;
  role: Role;
  channel: string;
};

/** What a caller is trying to do. Tool listing is not the enforcement. */
export type Action =
  | "read"
  | "create_proposal"
  | "approve_proposal"
  | "reconcile"
  | "vat_filed"
  | "period_lock"
  | "settings"
  | "tax_code_mapping"
  | "team"
  | "model_keys"
  | "whatsapp_link_others"
  | "audit_log"
  | "notes"
  | "export";

export type ApproveResource = {
  kind: string;
  totalMinor: bigint;
  createdByUserId: string;
  staffApproveMaxMinor: bigint;
  twoPersonRule: boolean;
};

export type AuthorizeDecision = { ok: true } | { ok: false; code: "FORBIDDEN" };

const STAFF_APPROVE_KINDS = new Set([
  "create_invoice",
  "record_expense",
  "record_payment",
  "categorise_batch",
]);

function forbidden(): AuthorizeDecision {
  return { ok: false, code: "FORBIDDEN" };
}

function roleAllowed(role: Role, allowed: readonly Role[]): AuthorizeDecision {
  switch (role) {
    case "owner":
    case "staff":
    case "accountant":
      return allowed.includes(role) ? { ok: true } : forbidden();
    default: {
      const unexpected: never = role;
      throw new Error(`Unknown role: ${String(unexpected)}`);
    }
  }
}

/**
 * Permission matrix. Amounts are integer minor units supplied by the caller.
 * This function does not know a currency or a tax rate.
 */
export function authorize(
  caller: Caller,
  action: Action,
  resource?: ApproveResource,
): AuthorizeDecision {
  switch (action) {
    case "read":
    case "notes":
    case "export":
      return { ok: true };
    case "audit_log":
      return roleAllowed(caller.role, ["owner", "accountant"]);
    case "create_proposal":
      return roleAllowed(caller.role, ["owner", "staff"]);
    case "approve_proposal":
      return authorizeApproval(caller, resource);
    case "reconcile":
    case "vat_filed":
    case "period_lock":
    case "settings":
    case "tax_code_mapping":
    case "team":
    case "model_keys":
    case "whatsapp_link_others":
      return roleAllowed(caller.role, ["owner"]);
    default: {
      const unexpected: never = action;
      throw new Error(`Unknown action: ${String(unexpected)}`);
    }
  }
}

function authorizeApproval(
  caller: Caller,
  resource: ApproveResource | undefined,
): AuthorizeDecision {
  if (resource === undefined || typeof resource.totalMinor !== "bigint") {
    return forbidden();
  }
  switch (caller.role) {
    case "owner":
      return { ok: true };
    case "accountant":
      return forbidden();
    case "staff":
      if (!STAFF_APPROVE_KINDS.has(resource.kind)) {
        return forbidden();
      }
      if (resource.totalMinor > resource.staffApproveMaxMinor) {
        return forbidden();
      }
      if (
        resource.twoPersonRule &&
        resource.createdByUserId === caller.userId
      ) {
        return forbidden();
      }
      return { ok: true };
    default: {
      const unexpected: never = caller.role;
      throw new Error(`Unknown role: ${String(unexpected)}`);
    }
  }
}
