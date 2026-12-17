/** Queue name shared by the producer and the consumer. */
export const QUEUE_NAME = "jobs";

/** Commit-style retries: three attempts, exponential backoff. */
export const JOB_ATTEMPTS = 3;

export const JOB_BACKOFF_MS = 1_000;

/** Fields under this confidence are flagged. The number is not a tax rate. */
export const EXTRACTION_MIN_CONFIDENCE = 0.85;

/** Downloaded media larger than this is rejected. */
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

/** How many days ahead a due date still produces a reminder. */
export const REMINDER_LEAD_DAYS = 7;

export const JOB = {
  media: "media.download",
  extraction: "extraction",
  transcribe: "speech.transcribe",
  bankImport: "bank.import",
  expiry: "proposal.expiry",
  verify: "commit.verify",
  reminder: "deadline.reminder",
} as const;

export type JobName = (typeof JOB)[keyof typeof JOB];

const JOB_NAMES = new Set<string>(Object.values(JOB));

/** True when `name` is one of the worker jobs. */
export function isJobName(name: string): name is JobName {
  return JOB_NAMES.has(name);
}
