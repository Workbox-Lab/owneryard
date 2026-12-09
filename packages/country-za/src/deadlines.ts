import type { Deadline } from "@tallyhand/core";

import { PackCapabilityError } from "./capability.js";
import { assertIsoDate, businessDayOnOrBefore } from "./holidays.js";

export type VatCategory = "A" | "B" | "C" | "OTHER";

const VAT_DUE_DAY = 25;
const EMP_DUE_DAY = 7;

function readCategory(
  business: Readonly<Record<string, unknown>>,
): VatCategory | undefined {
  const value = business.vatCategory;
  if (value === undefined) {
    return undefined;
  }
  switch (value) {
    case "A":
      return "A";
    case "B":
      return "B";
    case "C":
      return "C";
    case "OTHER":
      return "OTHER";
    default:
      throw new PackCapabilityError(`VAT category ${String(value)}`);
  }
}

function readWindow(
  business: Readonly<Record<string, unknown>>,
  key: "from" | "to",
): string | undefined {
  const value = business[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new TypeError(`${key} must be an ISO date`);
  }
  assertIsoDate(value);
  return value;
}

function inWindow(
  due: string,
  from: string | undefined,
  to: string | undefined,
): boolean {
  if (from !== undefined && due < from) {
    return false;
  }
  if (to !== undefined && due > to) {
    return false;
  }
  return true;
}

function dueDate(year: number, month: number, day: number): string {
  const dueMonth = month === 12 ? 1 : month + 1;
  const dueYear = month === 12 ? year + 1 : year;
  const nominal = `${String(dueYear)}-${String(dueMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return businessDayOnOrBefore(nominal);
}

function categoryEnds(category: VatCategory, month: number): boolean {
  switch (category) {
    case "A":
      return month % 2 === 1;
    case "B":
      return month % 2 === 0;
    case "C":
      return true;
    case "OTHER":
      return false;
    default: {
      const unexpected: never = category;
      throw new Error(`Unknown VAT category: ${String(unexpected)}`);
    }
  }
}

/**
 * VAT201 and EMP201 due dates. VAT201 is the 25th of the month after the
 * period, and EMP201 is the 7th of the next month. Either date moves to the
 * preceding business day when it falls on a weekend or a public holiday.
 * Category A ends in odd months, B in even months, C is monthly, and OTHER
 * is stored but not calculated. This does not file a return.
 */
export function zaDeadlines(
  business: Readonly<Record<string, unknown>>,
): readonly Deadline[] {
  const category = readCategory(business);
  const employer = business.employer === true;
  const from = readWindow(business, "from");
  const to = readWindow(business, "to");
  if (from !== undefined && to !== undefined && from > to) {
    return [];
  }

  const deadlines: Deadline[] = [];
  for (let year = 2025; year <= 2028; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      if (category !== undefined && categoryEnds(category, month)) {
        const due = dueDate(year, month, VAT_DUE_DAY);
        if (inWindow(due, from, to)) {
          deadlines.push({ kind: "VAT201", due });
        }
      }
      if (employer) {
        const due = dueDate(year, month, EMP_DUE_DAY);
        if (inWindow(due, from, to)) {
          deadlines.push({ kind: "EMP201", due });
        }
      }
    }
  }
  return deadlines.sort((left, right) => {
    if (left.due < right.due) {
      return -1;
    }
    if (left.due > right.due) {
      return 1;
    }
    if (left.kind < right.kind) {
      return -1;
    }
    if (left.kind > right.kind) {
      return 1;
    }
    return 0;
  });
}
