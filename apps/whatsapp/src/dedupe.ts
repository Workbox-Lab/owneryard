const DAY_MS = 86_400_000;

/** How long a seen webhook id stays claimed. */
export const DEDUPE_TTL_MS = 7 * DAY_MS;

/**
 * First claim wins until the TTL passes. Keys use the `wa:msg:` and
 * `wa:status:` prefixes.
 */
export class MemoryDedupe {
  private readonly until = new Map<string, number>();

  constructor(private readonly now: () => Date) {}

  claim(key: string): boolean {
    const time = this.now().getTime();
    const expiry = this.until.get(key);
    if (expiry !== undefined && expiry > time) {
      return false;
    }
    this.until.set(key, time + DEDUPE_TTL_MS);
    return true;
  }
}
