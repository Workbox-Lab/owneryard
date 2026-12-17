import {
  Queue,
  Worker,
  type ConnectionOptions,
  type DefaultJobOptions,
} from "bullmq";

import { JOB_ATTEMPTS, JOB_BACKOFF_MS, QUEUE_NAME } from "./constants.js";
import type { JobDeps } from "./deps.js";
import { processJob } from "./process.js";

/** Retries a failed job three times with exponential backoff. */
export const defaultJobOptions: DefaultJobOptions = {
  attempts: JOB_ATTEMPTS,
  backoff: { type: "exponential", delay: JOB_BACKOFF_MS },
};

/** Connection options for a Redis URL. The client does not retry a command forever. */
export function redisConnection(redisUrl: string): ConnectionOptions {
  return { url: redisUrl, maxRetriesPerRequest: null };
}

/** Queue that producers use. Constructing it connects to Redis. */
export function createJobQueue(connection: ConnectionOptions): Queue {
  return new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions,
  });
}

/**
 * Consumer for every worker job. Constructing it connects to Redis and
 * starts processing.
 */
export function createJobWorker(
  connection: ConnectionOptions,
  deps: JobDeps,
): Worker {
  return new Worker(QUEUE_NAME, (job) => processJob(job.name, job.data, deps), {
    connection,
  });
}
