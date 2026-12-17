/** A Postgres or PGlite connection that can run parameterised SQL. */
export type Sql = {
  query(
    text: string,
    params?: readonly unknown[],
  ): Promise<Record<string, unknown>[]>;
};

export type ClaimedJob = {
  id: string;
  name: string;
  payload: unknown;
  attempts: number;
};

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jobs_status CHECK (status in ('queued', 'active', 'done', 'failed'))
)`;

const CLAIM = `
UPDATE jobs
SET status = 'active', locked_at = now(), attempts = attempts + 1
WHERE id = (
  SELECT id FROM jobs
  WHERE status = 'queued' AND available_at <= now()
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING id, name, payload, attempts`;

/** Creates the job table when it is missing. */
export async function ensureJobsTable(sql: Sql): Promise<void> {
  await sql.query(CREATE_TABLE);
}

/** Inserts one queued job and returns its id. */
export async function enqueueJob(
  sql: Sql,
  name: string,
  payload: unknown,
): Promise<string> {
  const id = crypto.randomUUID();
  await sql.query(
    "insert into jobs (id, name, payload, status) values ($1, $2, $3::jsonb, 'queued')",
    [id, name, JSON.stringify(payload)],
  );
  return id;
}

/**
 * Claims the oldest queued job. `FOR UPDATE SKIP LOCKED` lets two workers
 * each take a different row.
 */
export async function claimJob(sql: Sql): Promise<ClaimedJob | null> {
  const rows = await sql.query(CLAIM);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  const id = text(row.id);
  const name = text(row.name);
  if (id === null || name === null) {
    return null;
  }
  return {
    id,
    name,
    payload: row.payload,
    attempts: numberValue(row.attempts),
  };
}

/** Marks a claimed job done. */
export async function completeJob(sql: Sql, id: string): Promise<void> {
  await sql.query(
    "update jobs set status = 'done', locked_at = null where id = $1",
    [id],
  );
}

export type JobRecord = {
  id: string;
  name: string;
  status: string;
  lastError: string | null;
};

/** Reads one job. Returns null when the id is unknown. */
export async function getJob(sql: Sql, id: string): Promise<JobRecord | null> {
  const rows = await sql.query(
    "select id, name, status, last_error from jobs where id = $1",
    [id],
  );
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  const jobId = text(row.id);
  const name = text(row.name);
  const status = text(row.status);
  if (jobId === null || name === null || status === null) {
    return null;
  }
  return {
    id: jobId,
    name,
    status,
    lastError: typeof row.last_error === "string" ? row.last_error : null,
  };
}

/** Marks a claimed job failed. The error text is stored, not logged here. */
export async function failJob(
  sql: Sql,
  id: string,
  error: string,
): Promise<void> {
  await sql.query(
    "update jobs set status = 'failed', last_error = $2, locked_at = null where id = $1",
    [id, error],
  );
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberValue(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return Number(value);
  }
  return 0;
}
