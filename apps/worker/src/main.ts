import { emptyDeps } from "./deps.js";
import { createJobWorker, redisConnection } from "./queue.js";

const redisUrl = process.env.REDIS_URL?.trim();
if (redisUrl === undefined || redisUrl.length === 0) {
  throw new Error("REDIS_URL is required");
}

const worker = createJobWorker(redisConnection(redisUrl), emptyDeps());

async function stop(): Promise<void> {
  await worker.close();
}

process.on("SIGINT", () => {
  void stop();
});
process.on("SIGTERM", () => {
  void stop();
});
