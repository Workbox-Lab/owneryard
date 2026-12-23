import { claimJob, completeJob, failJob, type Sql } from "@tallyhand/queue";

/**
 * Claims queued jobs until `stop` is called. A `noop` job finishes.
 * Any other name is marked failed. Errors after the database closes are ignored.
 */
export function startJobWorker(sql: Sql, intervalMs: number): () => void {
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped) {
      return;
    }
    void pump(sql);
  }, intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

async function requeue(sql: Sql, id: string): Promise<void> {
  await sql.query(
    "update jobs set status = 'queued', locked_at = null where id = $1",
    [id],
  );
}

async function pump(sql: Sql): Promise<void> {
  try {
    const job = await claimJob(sql);
    if (job === null) {
      return;
    }
    switch (job.name) {
      case "noop":
        await completeJob(sql, job.id);
        return;
      case "proposal.commit":
        await requeue(sql, job.id);
        return;
      default:
        await failJob(sql, job.id, "unknown job");
    }
  } catch {
    // The database may already be closed.
  }
}
