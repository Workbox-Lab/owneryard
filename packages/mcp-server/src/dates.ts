const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function parseDay(value: string): Date {
  const match = DAY.exec(value);
  if (match === null) {
    throw new Error("Date must be YYYY-MM-DD");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function previousPeriod(
  from: string,
  to: string,
): { from: string; to: string } {
  const start = parseDay(from);
  const end = parseDay(to);
  const length = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const previousEnd = new Date(start.getTime() - DAY_MS);
  const previousStart = new Date(previousEnd.getTime() - (length - 1) * DAY_MS);
  return { from: formatDay(previousStart), to: formatDay(previousEnd) };
}

export function addDays(value: string, days: number): string {
  const start = parseDay(value);
  return formatDay(new Date(start.getTime() + days * DAY_MS));
}

export function previousYear(
  from: string,
  to: string,
): { from: string; to: string } {
  return { from: shiftYear(from), to: shiftYear(to) };
}

function shiftYear(value: string): string {
  const match = DAY.exec(value);
  if (match === null) {
    throw new Error("Date must be YYYY-MM-DD");
  }
  const year = Number(match[1]) - 1;
  return `${String(year).padStart(4, "0")}-${match[2]}-${match[3]}`;
}
