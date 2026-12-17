import type { ColumnMap, DateOrder } from "@tallyhand/bank-import";
import type { ExtractedSlip } from "@tallyhand/extract";

import { parseImport, type BankImportResult } from "./bank.js";
import { isJobName, JOB, type JobName } from "./constants.js";
import type { JobDeps, ReminderRecord } from "./deps.js";
import { expireProposals, type ExpiryResult } from "./expiry.js";
import { extractDocument } from "./extraction.js";
import { downloadMedia, type MediaDownloadResult } from "./media.js";
import { recordDeadlineReminders } from "./reminder.js";
import { transcribeSpeech, type Transcript } from "./transcribe.js";
import { verifyCommit, type VerifyResult } from "./verify.js";

export type JobOutcome =
  | MediaDownloadResult
  | ExtractedSlip
  | Transcript
  | BankImportResult
  | ExpiryResult
  | VerifyResult
  | { recorded: readonly ReminderRecord[] };

/**
 * Runs one job by name. Unknown names throw. The reminder job records a
 * draft and does not use `deps.messenger`.
 */
export async function processJob(
  name: string,
  data: unknown,
  deps: JobDeps,
): Promise<JobOutcome> {
  if (!isJobName(name)) {
    throw new Error(`Unknown job: ${name}`);
  }
  switch (name) {
    case JOB.media:
      return downloadMedia(readMedia(data), deps);
    case JOB.extraction:
      return extractDocument(readDocument(data), deps);
    case JOB.transcribe:
      return transcribeSpeech(readDocument(data), deps);
    case JOB.bankImport:
      return parseImport(readBank(data), deps);
    case JOB.expiry:
      return expireProposals(readBusiness(data), deps);
    case JOB.verify:
      return verifyCommit(readVerify(data), deps);
    case JOB.reminder:
      return recordDeadlineReminders(readBusiness(data), deps);
    default: {
      const unexpected: never = name;
      throw new Error(`Unknown job: ${String(unexpected)}`);
    }
  }
}

export type { JobName };

function readRecord(data: unknown): Record<string, unknown> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("Job payload must be an object");
  }
  return data as Record<string, unknown>;
}

function requiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${key} is required`);
  }
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  if (!(key in record) || record[key] === undefined) {
    return undefined;
  }
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${key} must be a string`);
  }
  return value;
}

function readMedia(data: unknown): {
  url: string;
  mime: string;
  authorization?: string;
} {
  const record = readRecord(data);
  const authorization = optionalString(record, "authorization");
  return {
    url: requiredString(record, "url"),
    mime: requiredString(record, "mime"),
    ...(authorization !== undefined ? { authorization } : {}),
  };
}

function readDocument(data: unknown): { documentId: string } {
  return { documentId: requiredString(readRecord(data), "documentId") };
}

function readBusiness(data: unknown): { businessId?: string } {
  const businessId = optionalString(readRecord(data), "businessId");
  return businessId !== undefined ? { businessId } : {};
}

function readVerify(data: unknown): { proposalId: string } {
  return { proposalId: requiredString(readRecord(data), "proposalId") };
}

function readBank(data: unknown): {
  content: string;
  accountKey: string;
  profileId?: string;
  columnMap?: ColumnMap;
  seenFingerprints?: readonly string[];
} {
  const record = readRecord(data);
  const profileId = optionalString(record, "profileId");
  const columnMap = readColumnMap(record.columnMap);
  const seenFingerprints = readFingerprints(record.seenFingerprints);
  return {
    content: requiredString(record, "content"),
    accountKey: requiredString(record, "accountKey"),
    ...(profileId !== undefined ? { profileId } : {}),
    ...(columnMap !== undefined ? { columnMap } : {}),
    ...(seenFingerprints !== undefined ? { seenFingerprints } : {}),
  };
}

function readColumnMap(value: unknown): ColumnMap | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("columnMap must be an object");
  }
  const record = value as Record<string, unknown>;
  const dateOrder = readDateOrder(record.dateOrder);
  const decimalMark = readDecimalMark(record.decimalMark);
  const amount = optionalString(record, "amount");
  const debit = optionalString(record, "debit");
  const credit = optionalString(record, "credit");
  const balance = optionalString(record, "balance");
  const delimiter = optionalString(record, "delimiter");
  return {
    date: requiredString(record, "date"),
    description: requiredString(record, "description"),
    ...(amount !== undefined ? { amount } : {}),
    ...(debit !== undefined ? { debit } : {}),
    ...(credit !== undefined ? { credit } : {}),
    ...(balance !== undefined ? { balance } : {}),
    ...(delimiter !== undefined ? { delimiter } : {}),
    ...(dateOrder !== undefined ? { dateOrder } : {}),
    ...(decimalMark !== undefined ? { decimalMark } : {}),
    ...(typeof record.hasHeader === "boolean"
      ? { hasHeader: record.hasHeader }
      : {}),
  };
}

function readDateOrder(value: unknown): DateOrder | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "YMD" || value === "DMY" || value === "MDY") {
    return value;
  }
  throw new Error("dateOrder is invalid");
}

function readDecimalMark(value: unknown): "." | "," | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "." || value === ",") {
    return value;
  }
  throw new Error("decimalMark is invalid");
}

function readFingerprints(value: unknown): readonly string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error("seenFingerprints must be a list of strings");
  }
  return value;
}
