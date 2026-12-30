/**
 * Exact money. USDC is held as integer micro-units (6 decimals) in bigint,
 * card amounts as integer cents, percentages as integer basis points.
 * Nothing in this file uses floating point.
 */

export const USDC_DECIMALS = 6;
export const MICRO_PER_USDC = 1_000_000n;
export const MICRO_PER_CENT = 10_000n;
export const BPS_TOTAL = 10_000;

export class MoneyError extends Error {
  constructor(
    public readonly code:
      | "NOT_A_NUMBER"
      | "TOO_PRECISE"
      | "NEGATIVE"
      | "ZERO"
      | "TOO_LARGE"
      | "FRACTIONAL_CENT",
    message: string,
  ) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Ceiling for one payday in this pilot. Keeps typos from becoming plans. */
export const MAX_PAYDAY_MICRO = 1_000_000n * MICRO_PER_USDC;

function parseDecimal(input: string, decimals: number, label: string): bigint {
  const text = input.trim().replace(/,(?=\d{3}(\D|$))/g, "");
  if (/^-/.test(text)) throw new MoneyError("NEGATIVE", `${label} can’t be negative.`);
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new MoneyError("NOT_A_NUMBER", `Enter ${label.toLowerCase()} as a number, like 360 or 360.50.`);
  const whole = match[1]!;
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) {
    throw new MoneyError("TOO_PRECISE", `${label} can have at most ${decimals} decimal places.`);
  }
  if (whole.length > 15) throw new MoneyError("TOO_LARGE", `${label} is too large.`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}

export function parseUsdc(input: string): bigint {
  return parseDecimal(input, USDC_DECIMALS, "Amount");
}

export function parsePositiveUsdc(input: string): bigint {
  const micro = parseUsdc(input);
  if (micro === 0n) throw new MoneyError("ZERO", "Amount must be more than zero.");
  if (micro > MAX_PAYDAY_MICRO) throw new MoneyError("TOO_LARGE", "This pilot handles up to 1,000,000 USDC per payday.");
  return micro;
}

/** Card amounts are dollars and cents. */
export function parseCents(input: string): bigint {
  return parseDecimal(input, 2, "Card amount");
}

function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Two decimals when exact, otherwise every significant decimal. Never rounds. */
export function formatUsdc(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = group((abs / MICRO_PER_USDC).toString());
  const fraction = (abs % MICRO_PER_USDC).toString().padStart(6, "0");
  const trimmed = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `${negative ? "−" : ""}${whole}.${trimmed}`;
}

export function formatCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  return `${negative ? "−" : ""}${group((abs / 100n).toString())}.${(abs % 100n).toString().padStart(2, "0")}`;
}

/** Plain decimal string for JSON and APIs, no grouping. */
export function microToDecimal(micro: bigint): string {
  if (micro < 0n) throw new MoneyError("NEGATIVE", "Amount can’t be negative.");
  return `${micro / MICRO_PER_USDC}.${(micro % MICRO_PER_USDC).toString().padStart(6, "0")}`;
}

/** Assumes 1 USDC = $1, which is the assumption shown wherever this is used. */
export function centsToMicro(cents: bigint): bigint {
  return cents * MICRO_PER_CENT;
}

/** Refuses to hide a fractional cent. */
export function microToCentsExact(micro: bigint): bigint {
  if (micro % MICRO_PER_CENT !== 0n) {
    throw new MoneyError("FRACTIONAL_CENT", "This amount includes a fraction of a cent.");
  }
  return micro / MICRO_PER_CENT;
}

/** amount × bps / 10,000, rounded up so an estimate never understates a fee. */
export function bpsCeil(amount: bigint, bps: bigint): bigint {
  if (amount < 0n || bps < 0n) throw new MoneyError("NEGATIVE", "Amount can’t be negative.");
  return (amount * bps + 9_999n) / 10_000n;
}

export function sum(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

/**
 * Reads a JSON number or numeric string from a provider without float maths.
 * Provider amounts are sent as JSON numbers, so go through their shortest
 * decimal text and reject anything that does not fit the unit.
 */
export function decimalToUnits(value: string | number, decimals: number): bigint {
  const text = typeof value === "number" ? String(value) : value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new MoneyError("NOT_A_NUMBER", "The provider sent an amount that could not be read.");
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length > decimals) {
    throw new MoneyError("TOO_PRECISE", "The provider sent more decimal places than expected.");
  }
  return BigInt(match[1]!) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}
