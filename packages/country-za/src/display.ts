import { formatRand } from "./format.js";

/**
 * The function assigned to `zaPack.format.money`.
 * One argument, so a host can swap packs without knowing a display style.
 */
export function formatZaMoney(minor: bigint): string {
  return formatRand(minor);
}
