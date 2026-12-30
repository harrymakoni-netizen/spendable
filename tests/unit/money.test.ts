import { describe, expect, it } from "vitest";
import { bpsCeil, decimalToUnits, formatCents, formatUsdc, MoneyError, microToCentsExact, microToDecimal, parseCents, parsePositiveUsdc, parseUsdc, sum } from "@/domain/money";
import { computeOutcome, EXAMPLE_CARD_PRICING, EXAMPLE_SOLANA_TRANSFER_MICRO, quoteCard } from "@/domain/quote";
import { assertExactSplit, findDuplicateEmails, formatBps, parsePercent, splitByBps } from "@/domain/split";

const usdc = (text: string) => parseUsdc(text);
const maya = (network: "base" | "solana", card: { credit: string; isNew: boolean } | null, gross = "360") =>
  computeOutcome({
    network, gross: usdc(gross), transferDeduction: EXAMPLE_SOLANA_TRANSFER_MICRO,
    card: card && { creditCents: parseCents(card.credit), isNewCard: card.isNew, pricing: EXAMPLE_CARD_PRICING },
  });

describe("brief fixture: Maya’s 360 USDC", () => {
  it.each([
    ["new online card", maya("solana", { credit: "100", isNew: true }), ["360.00", "1.00", "10.05", "3.90", "100.00", "245.05"]],
    ["reused online card", maya("solana", { credit: "100", isNew: false }), ["360.00", "1.00", "0.00", "3.90", "100.00", "255.10"]],
    ["Base only", maya("base", null), ["360.00", "0.00", "0.00", "0.00", "0.00", "360.00"]],
  ] as const)("%s", (_name, { outcome, cardProblem }, expected) => {
    expect(cardProblem).toBeNull();
    expect([outcome.gross, outcome.transferDeduction, outcome.issuance, outcome.loadFee, outcome.cardCredit, outcome.walletAfterCard].map(formatUsdc)).toEqual(expected);
    // Every micro-unit is accounted for.
    expect(outcome.transferDeduction + outcome.issuance + outcome.loadFee + outcome.cardCredit + outcome.walletAfterCard).toBe(outcome.gross);
  });

  it("prices the smallest new card at $15.34", () => {
    expect(formatCents(quoteCard(500n, true, EXAMPLE_CARD_PRICING).totalCents)).toBe("15.34");
  });

  it("repeat loads save exactly the issuance", () => {
    const first = maya("solana", { credit: "100", isNew: true }).outcome.walletAfterCard;
    const second = maya("solana", { credit: "100", isNew: false }).outcome.walletAfterCard;
    expect(formatUsdc(second - first)).toBe("10.05");
  });
});

describe("card loads that can’t happen never block the payment", () => {
  it("unaffordable", () => {
    const { outcome, cardProblem } = maya("solana", { credit: "359", isNew: true });
    expect(cardProblem?.code).toBe("UNAFFORDABLE");
    expect(formatUsdc(outcome.netReceived)).toBe("359.00");
    expect(outcome.cardCredit).toBe(0n);
  });
  it("affordable to the cent, then one cent over", () => {
    // 15.34 card + 1.00 transfer
    expect(maya("solana", { credit: "5", isNew: true }, "16.34").cardProblem).toBeNull();
    const over = maya("solana", { credit: "5", isNew: true }, "16.33").cardProblem;
    expect(over).toEqual({ code: "UNAFFORDABLE", shortByMicro: 10_000n });
  });
  it("below the minimum", () => expect(maya("solana", { credit: "4.99", isNew: false }).cardProblem?.code).toBe("BELOW_MINIMUM"));
  it("not on Base", () => expect(maya("base", { credit: "100", isNew: true }).cardProblem?.code).toBe("NEEDS_SOLANA"));
  it("rejects a transfer fee larger than the payment", () => expect(() => maya("solana", null, "0.5")).toThrow(RangeError));
});

describe("parsing", () => {
  it("keeps all six decimals", () => {
    expect(usdc("0.000001")).toBe(1n);
    expect(formatUsdc(1n)).toBe("0.000001");
    expect(usdc("1,200.5")).toBe(1_200_500_000n);
    expect(formatUsdc(1_200_500_000n)).toBe("1,200.50");
    expect(microToDecimal(1_200_500_000n)).toBe("1200.500000");
  });
  it.each([["-5", "NEGATIVE"], ["1.0000001", "TOO_PRECISE"], ["abc", "NOT_A_NUMBER"], ["", "NOT_A_NUMBER"], ["1e6", "NOT_A_NUMBER"], ["0x10", "NOT_A_NUMBER"], ["1.2.3", "NOT_A_NUMBER"], ["9".repeat(16), "TOO_LARGE"]])(
    "refuses %s", (text, code) => {
      expect(() => usdc(text)).toThrow(MoneyError);
      try { usdc(text); } catch (error) { expect((error as MoneyError).code).toBe(code); }
    });
  it("refuses zero and excessive totals", () => {
    expect(() => parsePositiveUsdc("0")).toThrow(/more than zero/);
    expect(() => parsePositiveUsdc("1000000.01")).toThrow(/up to/);
  });
  it("refuses fractional cents rather than hiding them", () => {
    expect(() => parseCents("1.005")).toThrow(/2 decimal/);
    expect(() => microToCentsExact(1_005_001n)).toThrow(/fraction of a cent/);
    expect(microToCentsExact(1_000_000n)).toBe(100n);
  });
  it("is exact where floats are not", () => {
    expect(sum([usdc("0.1"), usdc("0.2")])).toBe(usdc("0.3"));
    expect(usdc("999999999999999.999999")).toBe(999_999_999_999_999_999_999n);
  });
  it("reads provider numbers through their text", () => {
    expect(decimalToUnits(10.05, 2)).toBe(1005n);
    expect(decimalToUnits("113.950000", 2)).toBe(11395n);
    expect(() => decimalToUnits(1.001, 2)).toThrow();
    expect(() => decimalToUnits(1e-7, 6)).toThrow();
  });
  it("rounds fee estimates up", () => expect(bpsCeil(501n, 380n)).toBe(20n));
});

describe("splitting", () => {
  it("splits the example exactly", () => {
    const { amounts, hasRounding } = splitByBps(usdc("1200"), [5000, 3000, 2000]);
    expect(amounts.map(formatUsdc)).toEqual(["600.00", "360.00", "240.00"]);
    expect(hasRounding).toBe(false);
  });
  it("gives leftover units out the same way every time", () => {
    const first = splitByBps(100n, [3334, 3333, 3333]);
    expect(first.amounts).toEqual([34n, 33n, 33n]);
    expect(splitByBps(usdc("0.000005"), [5000, 5000]).amounts).toEqual([3n, 2n]);
    expect(splitByBps(100n, [3334, 3333, 3333])).toEqual(first);
  });
  it("always adds back to the total", () => {
    for (let total = 10_007n; total < 90_000n; total += 1_313n) {
      const { amounts } = splitByBps(total, [1111, 2222, 3333, 3332, 2]);
      expect(sum(amounts)).toBe(total);
    }
  });
  it.each([[[5000, 4999]], [[5000, 5001]], [[10000, 0]], [[-1, 10001]], [[33.3, 66.7]], [[]], [[1, 1, 1, 1, 1, 9995]]])("refuses %j", (shares) => {
    expect(() => splitByBps(usdc("10"), shares)).toThrow();
  });
  it("refuses fixed amounts that don’t match", () => {
    expect(() => assertExactSplit(100n, [60n, 41n])).toThrow(/more than the total/);
    expect(() => assertExactSplit(100n, [60n, 39n])).toThrow(/isn’t allocated/);
    expect(() => assertExactSplit(100n, [100n, 0n])).toThrow(/more than zero/);
    expect(() => assertExactSplit(100n, [60n, 40n])).not.toThrow();
  });
  it("finds the same person twice, whatever the case", () => {
    expect(findDuplicateEmails(["Maya@x.co", " maya@x.co ", "leo@x.co"])).toEqual(["maya@x.co"]);
  });
  it("reads percentages", () => {
    expect(parsePercent("33.33")).toBe(3333);
    expect(parsePercent("50")).toBe(5000);
    expect(() => parsePercent("33.333")).toThrow();
    expect(formatBps(3330)).toBe("33.3");
  });
});
