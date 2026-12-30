import { BPS_TOTAL, sum } from "./money";

export type SplitResult = {
  amounts: bigint[];
  /** Micro-units handed out after flooring, by index. Shown to the lead before they confirm. */
  adjustments: bigint[];
  hasRounding: boolean;
};

export class SplitError extends Error {
  constructor(
    public readonly code: "EMPTY" | "TOO_MANY" | "BAD_SHARE" | "NOT_100" | "NOT_EXACT" | "ZERO_SHARE",
    message: string,
  ) {
    super(message);
    this.name = "SplitError";
  }
}

export const MAX_RECIPIENTS = 5;

function checkCount(count: number) {
  if (count < 1) throw new SplitError("EMPTY", "Add at least one person.");
  if (count > MAX_RECIPIENTS) throw new SplitError("TOO_MANY", `A payday can have up to ${MAX_RECIPIENTS} people.`);
}

/**
 * Largest-remainder split. Ties go to the earlier person, so the same input
 * always gives the same output and the parts always add up to the total.
 */
export function splitByBps(total: bigint, shares: readonly number[]): SplitResult {
  checkCount(shares.length);
  for (const share of shares) {
    if (!Number.isInteger(share) || share < 0) throw new SplitError("BAD_SHARE", "Percentages can have at most two decimal places.");
    if (share === 0) throw new SplitError("ZERO_SHARE", "Everyone on the payday needs a share above zero.");
  }
  const shareTotal = shares.reduce((a, b) => a + b, 0);
  if (shareTotal !== BPS_TOTAL) {
    throw new SplitError("NOT_100", `Shares add up to ${formatBps(shareTotal)}%. They need to reach exactly 100%.`);
  }
  const parts = shares.map((share, index) => {
    const product = total * BigInt(share);
    return { index, floor: product / 10_000n, remainder: product % 10_000n };
  });
  let left = total - sum(parts.map((p) => p.floor));
  const adjustments = shares.map(() => 0n);
  const order = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of order) {
    if (left === 0n) break;
    adjustments[part.index] = 1n;
    left -= 1n;
  }
  const amounts = parts.map((p) => p.floor + adjustments[p.index]!);
  if (amounts.some((amount) => amount === 0n)) {
    throw new SplitError("ZERO_SHARE", "The total is too small to split this way.");
  }
  return { amounts, adjustments, hasRounding: parts.some((p) => p.remainder !== 0n) };
}

export function checkFixedSplit(total: bigint, amounts: readonly bigint[]): { remaining: bigint } {
  checkCount(amounts.length);
  if (amounts.some((amount) => amount <= 0n)) throw new SplitError("ZERO_SHARE", "Every amount must be more than zero.");
  return { remaining: total - sum(amounts) };
}

export function assertExactSplit(total: bigint, amounts: readonly bigint[]): void {
  const { remaining } = checkFixedSplit(total, amounts);
  if (remaining !== 0n) {
    throw new SplitError("NOT_EXACT", remaining > 0n ? "Some of the total isn’t allocated yet." : "The amounts come to more than the total.");
  }
}

export function formatBps(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const fraction = String(Math.abs(bps % 100)).padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

/** "33.33" → 3333. Rejects more than two decimals. */
export function parsePercent(input: string): number {
  const match = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(input.trim());
  if (!match) throw new SplitError("BAD_SHARE", "Enter a percentage with at most two decimal places.");
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
}

/** The same person must not appear twice on one payday. */
export function findDuplicateEmails(emails: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const raw of emails) {
    const email = normalizeEmail(raw);
    if (!email) continue;
    if (seen.has(email)) duplicates.add(email);
    seen.add(email);
  }
  return [...duplicates];
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
