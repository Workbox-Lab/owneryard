/** Slip fields at or above this are shown as OK. Below it, the badge says Check. */
export const EXTRACTION_MIN_CONFIDENCE = 0.85;

/**
 * Bulk approve needs every line at or above this, and no warnings.
 * A missing confidence is not high enough.
 */
export const BULK_APPROVE_MIN_CONFIDENCE = 0.9;

/** True when ReviewTable must keep Approve all off. */
export function bulkApproveBlocked(
  lines: readonly { confidence?: unknown }[],
  warnings: readonly unknown[],
): boolean {
  if (lines.length === 0 || warnings.length > 0) {
    return true;
  }
  return lines.some((line) => {
    const confidence = line.confidence;
    return (
      typeof confidence !== "number" || confidence < BULK_APPROVE_MIN_CONFIDENCE
    );
  });
}
