/**
 * Stable JSON: object keys are sorted, and minor units stay decimal strings.
 * Floats are rejected so money cannot be hashed from a binary fraction.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (value === null) {
    return null;
  }
  switch (typeof value) {
    case "string":
    case "boolean":
      return value;
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError(
          "Canonical JSON does not accept non-finite numbers",
        );
      }
      return value;
    case "bigint":
      throw new TypeError("Pass minor units as a decimal string");
    case "object":
      if (Array.isArray(value)) {
        return value.map((item) => canonicalize(item));
      }
      return canonicalizeObject(value);
    case "undefined":
    case "symbol":
    case "function":
      throw new TypeError(`Cannot canonicalize ${typeof value}`);
    default:
      throw new TypeError(`Cannot canonicalize ${typeof value}`);
  }
}

function canonicalizeObject(value: object): Record<string, unknown> {
  const entries = Object.entries(value).filter(
    (entry) => entry[1] !== undefined,
  );
  entries.sort((left, right) =>
    left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0,
  );
  const sorted: Record<string, unknown> = {};
  for (const [key, item] of entries) {
    sorted[key] = canonicalize(item);
  }
  return sorted;
}
