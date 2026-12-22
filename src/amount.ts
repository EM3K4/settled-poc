/**
 * Exact decimal handling for Stellar amounts.
 *
 * Stellar amounts are int64 counts of "stroops" (1 unit = 10^7 stroops), so a
 * decimal string with at most 7 fractional digits maps to exactly one bigint.
 * All monetary comparisons go through this, never through JS numbers.
 */
const STROOPS_PER_UNIT = 10_000_000n;
const INT64_MAX = 9_223_372_036_854_775_807n;
const DECIMAL_RE = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,7}))?$/;

export function toStroops(amount: string): bigint {
  if (typeof amount !== "string") {
    throw new TypeError("Amount must be a decimal string, not a number");
  }
  const match = DECIMAL_RE.exec(amount);
  if (!match) {
    throw new Error(`Invalid amount "${amount}": expected a decimal string with at most 7 fractional digits`);
  }
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? "").padEnd(7, "0"));
  const stroops = whole * STROOPS_PER_UNIT + fraction;
  if (stroops > INT64_MAX) {
    throw new Error(`Invalid amount "${amount}": exceeds Stellar int64 range`);
  }
  return stroops;
}

/** Canonical 7-decimal form, as Horizon and the SDK report amounts ("1.0000000"). */
export function fromStroops(stroops: bigint): string {
  if (stroops < 0n) throw new Error("Negative amounts are not supported");
  const whole = stroops / STROOPS_PER_UNIT;
  const fraction = (stroops % STROOPS_PER_UNIT).toString().padStart(7, "0");
  return `${whole}.${fraction}`;
}

export function canonicalAmount(amount: string): string {
  return fromStroops(toStroops(amount));
}
