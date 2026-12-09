import type { Llm } from "@tallyhand/llm";

import { slipSchema, type Finding, type Slip } from "./slip.js";
import { validateSlip } from "./validate.js";

export type ExtractedSlip = {
  slip: Slip;
  findings: readonly Finding[];
  raw: unknown;
};

/**
 * Reads a slip through the model client. The document is passed as data.
 * The result is not posted anywhere.
 */
export async function extractSlip(
  llm: Llm,
  input: {
    images?: Buffer[];
    text?: string;
    minConfidence: number;
  },
): Promise<ExtractedSlip> {
  const extracted = await llm.extractStructured({
    schema: slipSchema,
    ...(input.images !== undefined ? { images: input.images } : {}),
    ...(input.text !== undefined ? { text: input.text } : {}),
  });
  const slip = slipSchema.parse(extracted.value);
  return {
    slip,
    findings: validateSlip(slip, { minConfidence: input.minConfidence }),
    raw: extracted.raw,
  };
}
