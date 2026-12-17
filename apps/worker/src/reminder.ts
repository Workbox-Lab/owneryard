import type { JobDeps, ReminderRecord } from "./deps.js";

export type ReminderInput = {
  businessId?: string;
};

export type ReminderResult = {
  recorded: readonly ReminderRecord[];
};

/**
 * Records a draft reminder for each due date inside the lead window.
 * The record is not delivered, and no return is filed.
 */
export async function recordDeadlineReminders(
  input: ReminderInput,
  deps: JobDeps,
): Promise<ReminderResult> {
  const today = isoDate(deps.now());
  const until = addDays(today, deps.leadDays);
  const existing = await deps.reminders.list();
  const recorded: ReminderRecord[] = [];
  for (const business of deps.businesses) {
    if (input.businessId !== undefined && business.id !== input.businessId) {
      continue;
    }
    for (const deadline of deps.deadlines(business.profile)) {
      if (deadline.due < today || deadline.due > until) {
        continue;
      }
      if (hasRecord(existing, business.id, deadline.kind, deadline.due)) {
        continue;
      }
      if (hasRecord(recorded, business.id, deadline.kind, deadline.due)) {
        continue;
      }
      const record: ReminderRecord = {
        businessId: business.id,
        kind: deadline.kind,
        due: deadline.due,
        recordedAt: deps.now().toISOString(),
        delivered: false,
      };
      await deps.reminders.add(record);
      recorded.push(record);
    }
  }
  return { recorded };
}

function hasRecord(
  records: readonly ReminderRecord[],
  businessId: string,
  kind: string,
  due: string,
): boolean {
  return records.some(
    (record) =>
      record.businessId === businessId &&
      record.kind === kind &&
      record.due === due,
  );
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [yearText, monthText, dayText] = iso.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    throw new Error("The clock did not produce a date");
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
