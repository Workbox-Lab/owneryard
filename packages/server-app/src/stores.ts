export type SlipField = {
  name: string;
  value: string;
  confidence?: number;
};

/** A slip the review screen can load. Bytes stay on the server. */
export type StoredSlip = {
  document_id: string;
  fields: readonly SlipField[];
  filename: string;
  mime: string;
  bytes: Uint8Array;
  image_url?: string;
};

export type StoredReturn = {
  draft_id: string;
  kind: "VAT201" | "EMP201";
  fields: { id: string; amount_cents: number }[];
  blockers: string[];
  warnings: string[];
  due?: string;
};
