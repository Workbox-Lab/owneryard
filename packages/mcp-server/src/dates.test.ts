import { describe, expect, it } from "vitest";

import { previousPeriod, previousYear } from "./dates.js";

describe("report comparison dates", () => {
  it("steps back by the same inclusive length", () => {
    expect(previousPeriod("2026-03-01", "2026-03-31")).toEqual({
      from: "2026-01-29",
      to: "2026-02-28",
    });
  });

  it("steps back one year", () => {
    expect(previousYear("2026-03-01", "2026-03-31")).toEqual({
      from: "2025-03-01",
      to: "2025-03-31",
    });
  });
});
