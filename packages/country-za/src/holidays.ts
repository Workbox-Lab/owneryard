/**
 * Standing public holidays for 2026 and 2027 from the South African
 * Government list (gov.za), plus the Monday the Public Holidays Act adds
 * when one of those days falls on a Sunday. Once-off proclamations are not
 * in this table.
 */
const NAMED_HOLIDAYS: readonly { date: string; name: string }[] = [
  { date: "2026-01-01", name: "New Year's Day" },
  { date: "2026-03-21", name: "Human Rights Day" },
  { date: "2026-04-03", name: "Good Friday" },
  { date: "2026-04-06", name: "Family Day" },
  { date: "2026-04-27", name: "Freedom Day" },
  { date: "2026-05-01", name: "Workers' Day" },
  { date: "2026-06-16", name: "Youth Day" },
  { date: "2026-08-09", name: "National Women's Day" },
  { date: "2026-09-24", name: "Heritage Day" },
  { date: "2026-12-16", name: "Day of Reconciliation" },
  { date: "2026-12-25", name: "Christmas Day" },
  { date: "2026-12-26", name: "Day of Goodwill" },
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-03-21", name: "Human Rights Day" },
  { date: "2027-03-26", name: "Good Friday" },
  { date: "2027-03-29", name: "Family Day" },
  { date: "2027-04-27", name: "Freedom Day" },
  { date: "2027-05-01", name: "Workers' Day" },
  { date: "2027-06-16", name: "Youth Day" },
  { date: "2027-08-09", name: "National Women's Day" },
  { date: "2027-09-24", name: "Heritage Day" },
  { date: "2027-12-16", name: "Day of Reconciliation" },
  { date: "2027-12-25", name: "Christmas Day" },
  { date: "2027-12-26", name: "Day of Goodwill" },
];

export type PublicHoliday = {
  date: string;
  name: string;
};

function weekday(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`Invalid date ${iso}`);
  }
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`Invalid date ${iso}`);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function withSundayMondays(
  days: readonly PublicHoliday[],
): readonly PublicHoliday[] {
  const observed: PublicHoliday[] = [];
  for (const day of days) {
    if (weekday(day.date) === 0) {
      observed.push({
        date: addDays(day.date, 1),
        name: `${day.name} observed`,
      });
    }
  }
  return [...days, ...observed].sort((left, right) =>
    left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
  );
}

export const PUBLIC_HOLIDAYS_2026_2027: readonly PublicHoliday[] =
  withSundayMondays(NAMED_HOLIDAYS);

const HOLIDAY_DATES = new Set(
  PUBLIC_HOLIDAYS_2026_2027.map((holiday) => holiday.date),
);

/** True when `iso` is a dated public holiday in the 2026–2027 table. */
export function isPublicHoliday(iso: string): boolean {
  return HOLIDAY_DATES.has(iso);
}

export function assertIsoDate(iso: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new RangeError(`Invalid date ${iso}`);
  }
  const [year, month, day] = iso.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`Invalid date ${iso}`);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid date ${iso}`);
  }
}

/** Saturday, Sunday, or a public holiday in the 2026–2027 table. */
export function isBusinessDay(iso: string): boolean {
  assertIsoDate(iso);
  const day = weekday(iso);
  return day !== 0 && day !== 6 && !isPublicHoliday(iso);
}

/**
 * The date itself when it is a business day, otherwise the nearest earlier
 * business day. Weekends and the 2026–2027 public holidays both move it.
 */
export function businessDayOnOrBefore(iso: string): string {
  assertIsoDate(iso);
  let cursor = iso;
  for (let step = 0; step < 14; step += 1) {
    if (isBusinessDay(cursor)) {
      return cursor;
    }
    cursor = addDays(cursor, -1);
  }
  throw new RangeError(`No business day on or before ${iso}`);
}
