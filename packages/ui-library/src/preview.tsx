import { useFormatCents } from "./host.js";
import { isCentsKey, readCents } from "./money.js";

export function readRows(value: unknown): readonly Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item),
  );
}

export function PreviewBody({ preview }: { preview: Record<string, unknown> }) {
  const format = useFormatCents();
  const lines = readRows(preview.lines);
  const facts = Object.entries(preview).filter(
    (entry): entry is [string, string | number | boolean] => {
      const [key, value] = entry;
      if (key === "lines") {
        return false;
      }
      return (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      );
    },
  );
  return (
    <div className="oy-preview">
      {facts.length > 0 ? (
        <dl className="oy-facts">
          {facts.map(([key, value]) => (
            <div key={key}>
              <dt>{labelOf(key)}</dt>
              <dd>{displayFact(key, value, format)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {lines.length > 0 ? (
        <table className="oy-table">
          <thead>
            <tr>
              <th>Description</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td>{lineText(line)}</td>
                <td>{lineAmount(line, format)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

export function lineText(line: Record<string, unknown>): string {
  if (typeof line.description === "string" && line.description.length > 0) {
    return line.description;
  }
  if (typeof line.label === "string") {
    return line.label;
  }
  return "Line";
}

export function lineAmount(
  line: Record<string, unknown>,
  format: (cents: number) => string,
): string {
  const total = readCents(line.total_cents);
  if (total !== undefined) {
    return format(total);
  }
  const amount = readCents(line.amount_cents);
  if (amount !== undefined) {
    return format(amount);
  }
  return "—";
}

function displayFact(
  key: string,
  value: string | number | boolean,
  format: (cents: number) => string,
): string {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "number" && isCentsKey(key)) {
    return format(value);
  }
  return String(value);
}

function labelOf(key: string): string {
  return key.replaceAll("_", " ");
}
