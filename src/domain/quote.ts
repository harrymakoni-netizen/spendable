import { bpsCeil, centsToMicro, microToCentsExact } from "./money";

/** Prices in cents and basis points. Live values come from the provider. */
export type CardPricing = {
  issueCents: bigint;
  loadFeeBps: bigint;
  loadFixedCents: bigint;
  minLoadCents: bigint;
};

/** Fixture used by the guided example and arithmetic tests only. */
export const EXAMPLE_CARD_PRICING: CardPricing = {
  issueCents: 1_005n,
  loadFeeBps: 380n,
  loadFixedCents: 10n,
  minLoadCents: 500n,
};

/** Illustrative transfer deduction for the guided example. Live quotes come from Circle. */
export const EXAMPLE_SOLANA_TRANSFER_MICRO = 1_000_000n;

export type CardQuote = {
  creditCents: bigint;
  issueCents: bigint;
  loadFeeCents: bigint;
  totalCents: bigint;
};

export function quoteCard(creditCents: bigint, isNewCard: boolean, pricing: CardPricing): CardQuote {
  const issueCents = isNewCard ? pricing.issueCents : 0n;
  const loadFeeCents = bpsCeil(creditCents, pricing.loadFeeBps) + pricing.loadFixedCents;
  return { creditCents, issueCents, loadFeeCents, totalCents: creditCents + issueCents + loadFeeCents };
}

export type Network = "base" | "solana";

export type Outcome = {
  network: Network;
  gross: bigint;
  transferDeduction: bigint;
  /** What lands in the recipient’s wallet before any card is funded. */
  netReceived: bigint;
  issuance: bigint;
  loadFee: bigint;
  cardCredit: bigint;
  /** What stays in the wallet after the card is funded. */
  walletAfterCard: bigint;
};

export type CardProblem =
  | { code: "BELOW_MINIMUM"; minimumCents: bigint }
  | { code: "UNAFFORDABLE"; shortByMicro: bigint }
  | { code: "NEEDS_SOLANA" };

export type OutcomeResult = { outcome: Outcome; cardProblem: CardProblem | null };

export type OutcomeInput = {
  network: Network;
  gross: bigint;
  transferDeduction: bigint;
  card: { creditCents: bigint; isNewCard: boolean; pricing: CardPricing } | null;
};

/**
 * One payment, start to finish. A card load that can’t be afforded is dropped
 * and reported; it never blocks or shrinks the payment itself.
 */
export function computeOutcome(input: OutcomeInput): OutcomeResult {
  const { network, gross, card } = input;
  const transferDeduction = network === "base" ? 0n : input.transferDeduction;
  if (gross <= 0n) throw new RangeError("Gross amount must be positive.");
  if (transferDeduction >= gross) throw new RangeError("The transfer fee is more than the payment.");
  const netReceived = gross - transferDeduction;
  const plain: Outcome = {
    network,
    gross,
    transferDeduction,
    netReceived,
    issuance: 0n,
    loadFee: 0n,
    cardCredit: 0n,
    walletAfterCard: netReceived,
  };
  if (!card) return { outcome: plain, cardProblem: null };
  if (network === "base") return { outcome: plain, cardProblem: { code: "NEEDS_SOLANA" } };
  if (card.creditCents < card.pricing.minLoadCents) {
    return { outcome: plain, cardProblem: { code: "BELOW_MINIMUM", minimumCents: card.pricing.minLoadCents } };
  }
  const quote = quoteCard(card.creditCents, card.isNewCard, card.pricing);
  const total = centsToMicro(quote.totalCents);
  if (total > netReceived) {
    return { outcome: plain, cardProblem: { code: "UNAFFORDABLE", shortByMicro: total - netReceived } };
  }
  return {
    cardProblem: null,
    outcome: {
      ...plain,
      issuance: centsToMicro(quote.issueCents),
      loadFee: centsToMicro(quote.loadFeeCents),
      cardCredit: centsToMicro(quote.creditCents),
      walletAfterCard: netReceived - total,
    },
  };
}

/** Whole cents a wallet balance can cover, rounding down. */
export function spendableCents(micro: bigint): bigint {
  return microToCentsExact(micro - (micro % 10_000n));
}
