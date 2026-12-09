import { canonicalJson, sha256 } from "@tallyhand/core";

import { assertIsoDate, businessDayOnOrBefore } from "./holidays.js";

export type Emp201Draft = {
  kind: "EMP201";
  status: "draft";
  periodEnd: string;
  payeMinor: bigint;
  uifMinor: bigint;
  sdlMinor: bigint;
  totalMinor: bigint;
  due: string;
  hash: string;
};

function readTotal(value: bigint, label: string): bigint {
  if (typeof value !== "bigint") {
    throw new TypeError(`${label} must be minor units`);
  }
  return value;
}

function dueAfterMonth(periodEnd: string): string {
  const [yearText, monthText] = periodEnd.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const dueMonth = month === 12 ? 1 : month + 1;
  const dueYear = month === 12 ? year + 1 : year;
  const nominal = `${String(dueYear)}-${String(dueMonth).padStart(2, "0")}-07`;
  return businessDayOnOrBefore(nominal);
}

/**
 * EMP201 draft from payroll totals the caller typed. PAYE tables, the UIF
 * cap, the SDL threshold, and ETI are not applied. The due date is the 7th
 * of the next month, or the preceding business day. Nothing is submitted.
 */
export function draftEmp201(input: {
  periodEnd: string;
  payeMinor: bigint;
  uifMinor: bigint;
  sdlMinor: bigint;
}): Emp201Draft {
  assertIsoDate(input.periodEnd);
  const payeMinor = readTotal(input.payeMinor, "payeMinor");
  const uifMinor = readTotal(input.uifMinor, "uifMinor");
  const sdlMinor = readTotal(input.sdlMinor, "sdlMinor");
  const totalMinor = payeMinor + uifMinor + sdlMinor;
  const due = dueAfterMonth(input.periodEnd);
  const hash = sha256(
    canonicalJson({
      kind: "EMP201",
      periodEnd: input.periodEnd,
      payeMinor: payeMinor.toString(),
      uifMinor: uifMinor.toString(),
      sdlMinor: sdlMinor.toString(),
      totalMinor: totalMinor.toString(),
      due,
    }),
  );
  return {
    kind: "EMP201",
    status: "draft",
    periodEnd: input.periodEnd,
    payeMinor,
    uifMinor,
    sdlMinor,
    totalMinor,
    due,
    hash,
  };
}

export const payrollReturn = {
  kind: "PAYROLL" as const,
  draft: draftEmp201,
};
