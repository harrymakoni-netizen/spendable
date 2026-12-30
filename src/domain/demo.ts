import { centsToMicro, formatCents, parseUsdc, sum } from "./money";
import { computeOutcome, EXAMPLE_CARD_PRICING, EXAMPLE_SOLANA_TRANSFER_MICRO, quoteCard, type Network, type OutcomeResult } from "./quote";
import { splitByBps } from "./split";

/**
 * The guided example. Runs entirely in the browser with fixed numbers, never
 * touches a network, and is never counted as evidence. Amounts are kept as
 * decimal strings so the whole state can be saved as JSON.
 */

export const DEMO_TOTAL = parseUsdc("1200");
export const PURCHASE_CENTS = 1_250n;

export type PersonId = "tari" | "maya" | "leo";
export type Leg = "waiting" | "sending" | "failed" | "received";

export type DemoPerson = { id: PersonId; name: string; work: string; bps: number; network: Network | null; leg: Leg };
export type CardEvent = { kind: "load" | "purchase" | "declined" | "frozen" | "unfrozen"; cents: string; text: string };

export type DemoState = {
  version: 4;
  round: number;
  /** Maya has sent her choice to the lead. Until then nobody can pay her. */
  mayaReady: boolean;
  people: DemoPerson[];
  /** Cents Maya plans to put on a card this payday, or null for no card. */
  cardPlan: string | null;
  card: { balanceCents: string; frozen: boolean; events: CardEvent[] } | null;
  /** The load made this payday, once confirmed. */
  funded: { creditCents: string; issueCents: string; loadFeeCents: string } | null;
  cardSkipped: boolean;
  failLeoOnce: boolean;
};

export const DEFAULT_SPLIT: Record<PersonId, number> = { tari: 5000, maya: 3000, leo: 2000 };

export function initialDemo(split: Record<PersonId, number> = DEFAULT_SPLIT): DemoState {
  return {
    version: 4,
    round: 1,
    mayaReady: false,
    people: [
      { id: "tari", name: "Tari", work: "development", bps: split.tari, network: "solana", leg: "waiting" },
      { id: "maya", name: "Maya", work: "design", bps: split.maya, network: null, leg: "waiting" },
      { id: "leo", name: "Leo", work: "copywriting", bps: split.leo, network: "base", leg: "waiting" },
    ],
    cardPlan: null,
    card: null,
    funded: null,
    cardSkipped: false,
    failLeoOnce: false,
  };
}

export type DemoAction =
  | { type: "choose"; person: PersonId; network: Network }
  | { type: "planCard"; cents: bigint | null }
  | { type: "saveChoice" }
  | { type: "reopenChoice" }
  | { type: "skipCard" }
  | { type: "failLeo"; on: boolean }
  | { type: "approve"; person: PersonId }
  | { type: "settle"; person: PersonId }
  | { type: "fundCard" }
  | { type: "purchase" }
  | { type: "freeze"; frozen: boolean }
  | { type: "secondPayday" }
  | { type: "split"; split: Record<PersonId, number> }
  | { type: "reset" };

export const personIn = (state: DemoState, id: PersonId) => state.people.find((p) => p.id === id)!;
export const allReceived = (state: DemoState) => state.people.every((p) => p.leg === "received");

export function grossAmounts(state: DemoState): Record<PersonId, bigint> {
  const { amounts } = splitByBps(DEMO_TOTAL, state.people.map((p) => p.bps));
  return Object.fromEntries(state.people.map((p, i) => [p.id, amounts[i]!])) as Record<PersonId, bigint>;
}

/** Maya’s payment under any mix of network and card, always with the same assumptions. */
export function mayaOutcome(state: DemoState, network: Network, cardCents: bigint | null, isNewCard = state.card === null): OutcomeResult {
  return computeOutcome({
    network,
    gross: grossAmounts(state).maya,
    transferDeduction: EXAMPLE_SOLANA_TRANSFER_MICRO,
    card: cardCents === null ? null : { creditCents: cardCents, isNewCard, pricing: EXAMPLE_CARD_PRICING },
  });
}

/** What is still in Maya’s wallet, after the card payment she actually made. */
export function mayaWallet(state: DemoState): bigint {
  const { cardCredit, cardCosts } = summarize(state);
  return netFor(state, "maya") - cardCredit - cardCosts;
}

export function netFor(state: DemoState, id: PersonId): bigint {
  const person = personIn(state, id);
  const gross = grossAmounts(state)[id];
  return person.network === "solana" ? gross - EXAMPLE_SOLANA_TRANSFER_MICRO : gross;
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  const patch = (id: PersonId, change: Partial<DemoPerson>) => state.people.map((p) => (p.id === id ? { ...p, ...change } : p));
  switch (action.type) {
    case "choose": {
      const person = personIn(state, action.person);
      // Once a payment has been approved its destination is fixed, as in a real payday.
      if (person.leg !== "waiting" || (action.person === "maya" && state.mayaReady)) return state;
      return {
        ...state,
        people: patch(action.person, { network: action.network }),
        cardPlan: action.person === "maya" && action.network === "base" ? null : state.cardPlan,
      };
    }
    case "planCard":
      return state.funded ? state : { ...state, cardSkipped: false, cardPlan: action.cents === null ? null : action.cents.toString() };
    case "saveChoice": {
      const { network } = personIn(state, "maya");
      return network ? { ...state, mayaReady: true } : state;
    }
    case "reopenChoice":
      return personIn(state, "maya").leg === "waiting" ? { ...state, mayaReady: false } : state;
    case "skipCard":
      return state.funded ? state : { ...state, cardPlan: null, cardSkipped: true };
    case "failLeo":
      return { ...state, failLeoOnce: action.on };
    case "approve": {
      if (!canPay(state, action.person)) return state;
      return { ...state, people: patch(action.person, { leg: "sending" }) };
    }
    case "settle": {
      if (personIn(state, action.person).leg !== "sending") return state;
      if (action.person === "leo" && state.failLeoOnce) return { ...state, failLeoOnce: false, people: patch("leo", { leg: "failed" }) };
      return { ...state, people: patch(action.person, { leg: "received" }) };
    }
    case "fundCard": {
      if (state.funded || state.cardPlan === null || personIn(state, "maya").leg !== "received") return state;
      const credit = BigInt(state.cardPlan);
      const { cardProblem } = mayaOutcome(state, personIn(state, "maya").network!, credit);
      if (cardProblem) return state;
      const quote = quoteCard(credit, state.card === null, EXAMPLE_CARD_PRICING);
      const before = BigInt(state.card?.balanceCents ?? "0");
      return {
        ...state,
        funded: { creditCents: credit.toString(), issueCents: quote.issueCents.toString(), loadFeeCents: quote.loadFeeCents.toString() },
        card: {
          balanceCents: (before + credit).toString(),
          frozen: state.card?.frozen ?? false,
          events: [...(state.card?.events ?? []), { kind: "load", cents: credit.toString(), text: `Added $${formatCents(credit)}` }],
        },
      };
    }
    case "purchase": {
      if (!state.card) return state;
      const balance = BigInt(state.card.balanceCents);
      const reason = state.card.frozen ? "the card is frozen" : balance < PURCHASE_CENTS ? "the balance is too low" : null;
      const event: CardEvent = reason
        ? { kind: "declined", cents: PURCHASE_CENTS.toString(), text: `Declined $${formatCents(PURCHASE_CENTS)} because ${reason}` }
        : { kind: "purchase", cents: PURCHASE_CENTS.toString(), text: `Spent $${formatCents(PURCHASE_CENTS)} at an example shop` };
      return {
        ...state,
        card: { ...state.card, balanceCents: (reason ? balance : balance - PURCHASE_CENTS).toString(), events: [...state.card.events, event] },
      };
    }
    case "freeze":
      if (!state.card || state.card.frozen === action.frozen) return state;
      return {
        ...state,
        card: {
          ...state.card,
          frozen: action.frozen,
          events: [...state.card.events, { kind: action.frozen ? "frozen" : "unfrozen", cents: "0", text: action.frozen ? "Card frozen" : "Card unfrozen" }],
        },
      };
    case "secondPayday":
      // The card carries over. Choices, approvals and quotes all start again.
      return {
        ...initialDemo(Object.fromEntries(state.people.map((p) => [p.id, p.bps])) as Record<PersonId, number>),
        round: state.round + 1,
        card: state.card && { ...state.card, frozen: false },
      };
    case "split":
      return initialDemo(action.split);
    case "reset":
      return initialDemo();
  }
}

/** People can be paid as soon as they’re ready. Nobody has to wait for Maya. */
export function canPay(state: DemoState, id: PersonId): boolean {
  const person = personIn(state, id);
  return person.network !== null && (id !== "maya" || state.mayaReady) && (person.leg === "waiting" || person.leg === "failed");
}

export type DemoSummary = {
  choseSolana: number;
  people: number;
  gross: bigint;
  net: bigint;
  transferFees: bigint;
  /** Part of what Maya already received, never extra money. */
  cardCredit: bigint;
  cardCosts: bigint;
};

export function summarize(state: DemoState): DemoSummary {
  const gross = grossAmounts(state);
  const net = sum(state.people.map((p) => netFor(state, p.id)));
  const total = sum(Object.values(gross));
  return {
    choseSolana: state.people.filter((p) => p.network === "solana").length,
    people: state.people.length,
    gross: total,
    net,
    transferFees: total - net,
    cardCredit: centsToMicro(BigInt(state.funded?.creditCents ?? "0")),
    cardCosts: centsToMicro(BigInt(state.funded?.issueCents ?? "0") + BigInt(state.funded?.loadFeeCents ?? "0")),
  };
}

/** Only accepts a saved state this version wrote. Anything else starts over. */
export function restoreDemo(text: string | null): DemoState | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as DemoState;
    if (value.version !== 4 || value.people?.length !== 3) return null;
    grossAmounts(value);
    if (value.cardPlan !== null) BigInt(value.cardPlan);
    if (value.card) BigInt(value.card.balanceCents);
    // A refresh mid-approval puts the leg back to waiting rather than guessing.
    return { ...value, people: value.people.map((p) => (p.leg === "sending" ? { ...p, leg: "waiting" } : p)) };
  } catch {
    return null;
  }
}
