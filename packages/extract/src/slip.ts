import { z } from "zod";

export const DOC_TYPES = [
  "tax_invoice",
  "abridged",
  "till_slip",
  "other",
] as const;

export type DocType = (typeof DOC_TYPES)[number];

const confidence = z.number().min(0).max(1);

export const slipLineSchema = z.object({
  description: z.string(),
  total_cents: z.number().int(),
});

export const slipSchema = z.object({
  supplier: z.string().nullable(),
  supplier_vat_no: z.string().nullable(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  total_cents: z.number().int().nonnegative(),
  vat_cents: z.number().int().nonnegative().nullable(),
  lines: z.array(slipLineSchema),
  doc_type: z.enum(DOC_TYPES),
  category: z.string().nullable(),
  confidence: z.object({
    supplier: confidence,
    supplier_vat_no: confidence,
    date: confidence,
    total_cents: confidence,
    vat_cents: confidence,
    lines: confidence,
    doc_type: confidence,
    category: confidence,
  }),
});

export type Slip = z.infer<typeof slipSchema>;
export type SlipLine = z.infer<typeof slipLineSchema>;

export type Finding = {
  code: string;
  severity: "info" | "warn" | "block";
  field?: string;
  message: string;
};
