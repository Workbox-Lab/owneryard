import { describe, expect, it } from "vitest";

import { draftEmp201, payrollReturn } from "./emp201.js";
import { zaPack } from "./pack.js";

describe("EMP201 draft", () => {
  it("sums the typed payroll totals and does not cap them", () => {
    const draft = draftEmp201({
      periodEnd: "2026-02-28",
      payeMinor: 100_000n,
      uifMinor: 999_999_999n,
      sdlMinor: 50_000_000n,
    });
    expect(draft.kind).toBe("EMP201");
    expect(draft.status).toBe("draft");
    expect(draft.payeMinor).toBe(100_000n);
    expect(draft.uifMinor).toBe(999_999_999n);
    expect(draft.sdlMinor).toBe(50_000_000n);
    expect(draft.totalMinor).toBe(1_050_099_999n);
    expect(draft.due).toBe("2026-03-06");
    expect(draft.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps the 7th when that day is a business day", () => {
    const draft = draftEmp201({
      periodEnd: "2026-03-31",
      payeMinor: 0n,
      uifMinor: 0n,
      sdlMinor: 0n,
    });
    expect(draft.due).toBe("2026-04-07");
    expect(draft.totalMinor).toBe(0n);
  });

  it("is the payroll drafter on the country pack", () => {
    expect(zaPack.returnDraft("PAYROLL")).toBe(payrollReturn);
  });
});
