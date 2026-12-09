import { describe, expect, it } from "vitest";

import { PackCapabilityError } from "./capability.js";
import {
  businessDayOnOrBefore,
  PUBLIC_HOLIDAYS_2026_2027,
} from "./holidays.js";
import { zaPack } from "./pack.js";

const HOLIDAY_DATES = [
  "2026-01-01",
  "2026-03-21",
  "2026-04-03",
  "2026-04-06",
  "2026-04-27",
  "2026-05-01",
  "2026-06-16",
  "2026-08-09",
  "2026-08-10",
  "2026-09-24",
  "2026-12-16",
  "2026-12-25",
  "2026-12-26",
  "2027-01-01",
  "2027-03-21",
  "2027-03-22",
  "2027-03-26",
  "2027-03-29",
  "2027-04-27",
  "2027-05-01",
  "2027-06-16",
  "2027-08-09",
  "2027-09-24",
  "2027-12-16",
  "2027-12-25",
  "2027-12-26",
  "2027-12-27",
];

describe("SA deadlines", () => {
  it("lists the 2026–2027 public holidays, including Sunday Mondays", () => {
    expect(PUBLIC_HOLIDAYS_2026_2027.map((holiday) => holiday.date)).toEqual(
      HOLIDAY_DATES,
    );
  });

  it("moves a due date off a weekend and off a public holiday", () => {
    expect(businessDayOnOrBefore("2026-04-25")).toBe("2026-04-24");
    expect(businessDayOnOrBefore("2026-10-25")).toBe("2026-10-23");
    expect(businessDayOnOrBefore("2026-12-25")).toBe("2026-12-24");
    expect(businessDayOnOrBefore("2026-05-25")).toBe("2026-05-25");
    expect(businessDayOnOrBefore("2027-03-07")).toBe("2027-03-05");
  });

  it("gives Category A the shifted 25th and Category B the unshifted one", () => {
    expect(
      zaPack.deadlines({
        vatCategory: "A",
        from: "2026-04-01",
        to: "2026-04-30",
      }),
    ).toEqual([{ kind: "VAT201", due: "2026-04-24" }]);
    expect(
      zaPack.deadlines({
        vatCategory: "B",
        from: "2026-04-01",
        to: "2026-04-30",
      }),
    ).toEqual([]);
    expect(
      zaPack.deadlines({
        vatCategory: "B",
        from: "2026-05-01",
        to: "2026-05-31",
      }),
    ).toEqual([{ kind: "VAT201", due: "2026-05-25" }]);
    expect(
      zaPack.deadlines({
        vatCategory: "A",
        from: "2026-10-01",
        to: "2026-10-31",
      }),
    ).toEqual([{ kind: "VAT201", due: "2026-10-23" }]);
    expect(
      zaPack.deadlines({
        vatCategory: "A",
        from: "2026-12-01",
        to: "2026-12-31",
      }),
    ).toEqual([{ kind: "VAT201", due: "2026-12-24" }]);
  });

  it("gives Category C a monthly 25th and leaves OTHER uncalculated", () => {
    expect(
      zaPack.deadlines({
        vatCategory: "C",
        from: "2026-02-01",
        to: "2026-02-28",
      }),
    ).toEqual([{ kind: "VAT201", due: "2026-02-25" }]);
    expect(
      zaPack.deadlines({
        vatCategory: "OTHER",
        from: "2026-01-01",
        to: "2027-12-31",
      }),
    ).toEqual([]);
  });

  it("puts EMP201 on the 7th or the preceding business day", () => {
    expect(
      zaPack.deadlines({
        employer: true,
        from: "2026-03-01",
        to: "2026-03-31",
      }),
    ).toEqual([{ kind: "EMP201", due: "2026-03-06" }]);
    expect(
      zaPack.deadlines({
        employer: true,
        vatCategory: "A",
        from: "2026-04-01",
        to: "2026-04-30",
      }),
    ).toEqual([
      { kind: "EMP201", due: "2026-04-07" },
      { kind: "VAT201", due: "2026-04-24" },
    ]);
  });

  it("rejects a VAT category this pack does not calculate", () => {
    expect(() => zaPack.deadlines({ vatCategory: "D" })).toThrow(
      PackCapabilityError,
    );
  });
});
