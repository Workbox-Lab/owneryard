import { LedgerError, type LedgerErrorCode } from "@tallyhand/ledger";

export type Query = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

export class BigcapitalHttp {
  readonly root: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch,
  ) {
    const trimmed = baseUrl.trim().replace(/\/$/, "");
    if (trimmed.length === 0) {
      throw new LedgerError("INVALID", "baseUrl is required");
    }
    this.root = trimmed.replace(/\/api$/, "");
  }

  async request(
    method: string,
    path: string,
    options?: { query?: Query; body?: unknown },
  ): Promise<unknown> {
    const url = new URL(`${this.root}${path}`);
    for (const [key, value] of Object.entries(options?.query ?? {})) {
      if (typeof value === "string") {
        url.searchParams.append(key, value);
      } else if (value !== undefined) {
        for (const item of value) {
          url.searchParams.append(key, item);
        }
      }
    }
    const response = await this.fetchImpl(url, {
      method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...(options?.body !== undefined
          ? { "content-type": "application/json" }
          : {}),
      },
      ...(options?.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    });
    const text = await response.text();
    const payload = text.length === 0 ? null : parseJson(text);
    if (!response.ok) {
      throw new LedgerError(
        errorCode(response.status, payload),
        errorMessage(response.status, payload),
      );
    }
    return payload;
  }

  async upload(
    path: string,
    file: { filename: string; mime: string; bytes: Uint8Array },
  ): Promise<unknown> {
    const form = new FormData();
    const copy = new Uint8Array(file.bytes.byteLength);
    copy.set(file.bytes);
    form.append("file", new Blob([copy], { type: file.mime }), file.filename);
    const response = await this.fetchImpl(new URL(`${this.root}${path}`), {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: form,
    });
    const text = await response.text();
    const payload = text.length === 0 ? null : parseJson(text);
    if (!response.ok) {
      throw new LedgerError(
        errorCode(response.status, payload),
        errorMessage(response.status, payload),
      );
    }
    return payload;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function errorCode(status: number, payload: unknown): LedgerErrorCode {
  const message = errorMessage(status, payload);
  if (/lock/i.test(message)) {
    return "LOCKED";
  }
  if (status === 404) {
    return "NOT_FOUND";
  }
  if (status === 409) {
    return "CONFLICT";
  }
  return "INVALID";
}

function errorMessage(status: number, payload: unknown): string {
  if (isRecord(payload)) {
    if (typeof payload.message === "string") {
      return payload.message;
    }
    if (Array.isArray(payload.errors)) {
      const first = payload.errors[0];
      if (isRecord(first) && typeof first.type === "string") {
        return first.type;
      }
    }
    if (Array.isArray(payload.message)) {
      const first = payload.message[0];
      if (isRecord(first) && isRecord(first.constraints)) {
        const constraint = Object.values(first.constraints)[0];
        if (typeof constraint === "string") {
          return constraint;
        }
      }
    }
  }
  return `Ledger request failed (${status})`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function pick(
  record: Record<string, unknown>,
  names: readonly string[],
): unknown {
  for (const name of names) {
    if (record[name] !== undefined && record[name] !== null) {
      return record[name];
    }
  }
  return undefined;
}

export function pickString(
  record: Record<string, unknown>,
  names: readonly string[],
): string | undefined {
  const value = pick(record, names);
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return undefined;
}

export function pickNumber(
  record: Record<string, unknown>,
  names: readonly string[],
): number | undefined {
  const value = pick(record, names);
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export function rowsOf(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (!isRecord(payload)) {
    return [];
  }
  for (const value of Object.values(payload)) {
    if (Array.isArray(value)) {
      return value.filter(isRecord);
    }
  }
  return [];
}
