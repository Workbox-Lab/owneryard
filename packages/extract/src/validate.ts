import type { Finding, Slip } from "./slip.js";

/**
 * Structural checks. Rates, evidence thresholds, and category tax rules
 * belong to the country pack that calls this, not here.
 */
export function validateSlip(
  slip: Slip,
  options: { minConfidence: number },
): Finding[] {
  const findings: Finding[] = [];
  for (const [field, score] of Object.entries(slip.confidence)) {
    if (score < options.minConfidence) {
      findings.push({
        code: "LOW_CONFIDENCE",
        severity: "warn",
        field,
        message: `${field} must be confirmed`,
      });
    }
  }
  if (slip.lines.length > 0) {
    const sum = slip.lines.reduce((total, line) => total + line.total_cents, 0);
    if (sum !== slip.total_cents) {
      findings.push({
        code: "LINE_TOTAL",
        severity: "warn",
        field: "lines",
        message: "Line totals do not add up to the slip total",
      });
    }
  }
  if (slip.vat_cents !== null && slip.vat_cents > slip.total_cents) {
    findings.push({
      code: "VAT_EXCEEDS_TOTAL",
      severity: "block",
      field: "vat_cents",
      message: "The tax amount is greater than the total",
    });
  }
  if (slip.date !== null && !calendarDate(slip.date)) {
    findings.push({
      code: "BAD_DATE",
      severity: "block",
      field: "date",
      message: "The date is not a calendar date",
    });
  }
  return findings;
}

function calendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
