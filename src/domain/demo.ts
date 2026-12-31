import { centsToMicro, formatCents, formatUsdc, parseUsdc, sum } from "./money";
import type { PaymentStage } from "./progress";
import { computeOutcome, EXAMPLE_CARD_PRICING, EXAMPLE_SOLANA_TRANSFER_MICRO, quoteCard, type Network, type OutcomeResult } from "./quote";
import { splitByBps } from "./split";

/**
 * The guided example. Runs entirely in the browser with fixed numbers, never
 * touches a network, and is never counted as evidence. Amounts are kept as
 * decimal strings so the whole state can be saved as JSON.
 */

export const DEMO_TOTAL = parseUsdc("1200");
export const PURCHASE_CENTS = 1_250n;
export const USUAL_FEE = EXAMPLE_SOLANA_TRANSFER_MICRO;
export const RAISED_FEE = parseUsdc("2");

export type PersonId = "tari" | "maya" | "leo";
export type Leg = "waiting" | "signing" | "submitted" | "confirming" | "unknown" | "failed" | "received";

export type DemoPerson = {
  id: PersonId;
  name: string;
  work: string;
  bps: number;
  network: Network | null;
  leg: Leg;
  /** The least this person agreed to receive. */
  minMicro: string | null;
  /** The delivery fee, fixed when the lead approved the payment. */
  feeMicro: string | null;
  tries: number;
};
export type CardEvent = { kind: "load" | "purchase" | "declined" | "frozen" | "unfrozen"; cents: string; reason?: "frozen" | "balance" };

export type DemoState = {
  version: 5;
  /** Goes up on every restart. Anything still moving from an earlier run is ignored. */
  run: number;
  round: number;
  /** Maya has sent her choice to the lead. Until then nobody can pay her. */
  mayaReady: boolean;
  /** Today’s example delivery fee to Solana. */
  feeMicro: string;
  people: DemoPerson[];
  /** Cents Maya plans to put on a card this payday, or null for no card. */
  cardPlan: string | null;
  card: { balanceCents: string; frozen: boolean; events: CardEvent[] } | null;
  /** The load made this payday, once confirmed. */
  funded: { creditCents: string; issueCents: string; loadFeeCents: string } | null;
  cardSkipped: boolean;
  /** Things the visitor asked to go wrong. Each happens once. */
  failLeoOnce: boolean;
  loseMayaOnce: boolean;
};

export const DEFAULT_SPLIT: Record<PersonId, number> = { tari: 5000, maya: 3000, leo: 2000 };

export function initialDemo(split: Record<PersonId, number> = DEFAULT_SPLIT, run = 1): DemoState {
  const base = { leg: "waiting" as const, minMicro: null, feeMicro: null, tries: 0 };
  const state: DemoState = {
    version: 5,
    run,
    round: 1,
    mayaReady: false,
    feeMicro: USUAL_FEE.toString(),
    people: [
      { id: "tari", name: "Tari", work: "development", bps: split.tari, network: "solana", ...base },
      { id: "maya", name: "Maya", work: "design", bps: split.maya, network: null, ...base },
      { id: "leo", name: "Leo", work: "copywriting", bps: split.leo, network: "base", ...base },
    ],
    cardPlan: null,
    card: null,
    funded: null,
    cardSkipped: false,
    failLeoOnce: false,
    loseMayaOnce: false,
  };
  return { ...state, people: state.people.map((p) => (p.id === "maya" ? p : { ...p, minMicro: teammateMinimum(state, p.id, p.network!).toString() })) };
}

export type DemoAction =
  | { type: "choose"; person: PersonId; network: Network }
  | { type: "planCard"; cents: bigint | null }
  | { type: "saveChoice" }
  | { type: "reopenChoice" }
  | { type: "agreeAgain" }
  | { type: "setFee"; micro: bigint }
  | { type: "skipCard" }
  | { type: "failLeo"; on: boolean }
  | { type: "loseMaya"; on: boolean }
  | { type: "approve"; person: PersonId }
  | { type: "check"; person: PersonId }
  | { type: "advance"; person: PersonId; run: number; tries: number; from: Leg }
  | { type: "fundCard" }
  | { type: "purchase" }
  | { type: "freeze"; frozen: boolean }
  | { type: "secondPayday" }
  | { type: "split"; split: Record<PersonId, number> }
  | { type: "reset" };

export const personIn = (state: DemoState, id: PersonId) => state.people.find((p) => p.id === id)!;
export const allReceived = (state: DemoState) => state.people.every((p) => p.leg === "received");

export function grossAmounts(state: Pick<DemoState, "people">): Record<PersonId, bigint> {
  const { amounts } = splitByBps(DEMO_TOTAL, state.people.map((p) => p.bps));
  return Object.fromEntries(state.people.map((p, i) => [p.id, amounts[i]!])) as Record<PersonId, bigint>;
}

/** Tari and Leo decided before the visitor arrived. On Solana they left room for a fee of up to 2.00. */
function teammateMinimum(state: Pick<DemoState, "people">, id: PersonId, network: Network): bigint {
  const gross = grossAmounts(state)[id];
  return network === "solana" ? gross - RAISED_FEE : gross;
}

/** The fee is today’s until the lead approves. After that it can’t change. */
export function feeFor(state: DemoState, id: PersonId, network = personIn(state, id).network): bigint {
  if (network !== "solana") return 0n;
  return BigInt(personIn(state, id).feeMicro ?? state.feeMicro);
}
export const netFor = (state: DemoState, id: PersonId): bigint => grossAmounts(state)[id] - feeFor(state, id);

/** Maya’s payment under any mix of network and card, always with the same assumptions. */
export function mayaOutcome(state: DemoState, network: Network, cardCents: bigint | null, isNewCard = state.card === null): OutcomeResult {
  return computeOutcome({
    network,
    gross: grossAmounts(state).maya,
    transferDeduction: feeFor(state, "maya", network),
    card: cardCents === null ? null : { creditCents: cardCents, isNewCard, pricing: EXAMPLE_CARD_PRICING },
  });
}

/** What Maya’s card load took out of her wallet this payday: the load itself, then its costs. */
export function cardSpend(state: DemoState): { credit: bigint; costs: bigint } {
  return {
    credit: centsToMicro(BigInt(state.funded?.creditCents ?? "0")),
    costs: centsToMicro(BigInt(state.funded?.issueCents ?? "0") + BigInt(state.funded?.loadFeeCents ?? "0")),
  };
}
/** What is still in Maya’s wallet. Spending on the card never changes this. */
export function mayaWallet(state: DemoState): bigint {
  const { credit, costs } = cardSpend(state);
  return netFor(state, "maya") - credit - costs;
}

export function stageFor(state: DemoState, id: PersonId): PaymentStage {
  const person = personIn(state, id);
  if (person.leg !== "waiting" && person.leg !== "failed") return person.leg;
  if (person.network === null || (id === "maya" && !state.mayaReady)) return "undecided";
  if (netFor(state, id) < BigInt(person.minMicro ?? "0")) return "paused";
  return person.leg === "failed" ? "failed" : "with_sender";
}

/** People can be paid as soon as they’re ready, unless the fee moved past what they agreed to. */
export function canPay(state: DemoState, id: PersonId): boolean {
  return ["with_sender", "failed"].includes(stageFor(state, id));
}

/* ---------- payments moving by themselves ---------- */

const NEXT_DELAY: Partial<Record<Leg, number>> = { signing: 600, submitted: 600, confirming: 700 };

/** Everything that should happen next without anyone pressing anything. The browser only keeps the timers. */
export function pendingMoves(state: DemoState): { key: string; delay: number; action: DemoAction }[] {
  return state.people.flatMap((p, i) => {
    const delay = NEXT_DELAY[p.leg];
    if (delay === undefined) return [];
    const action: DemoAction = { type: "advance", person: p.id, run: state.run, tries: p.tries, from: p.leg };
    return [{ key: `${state.run}:${p.id}:${p.tries}:${p.leg}`, delay: delay + (p.leg === "signing" ? i * 220 : 0), action }];
  });
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  const patch = (id: PersonId, change: Partial<DemoPerson>) => state.people.map((p) => (p.id === id ? { ...p, ...change } : p));
  switch (action.type) {
    case "choose": {
      const person = personIn(state, action.person);
      // Once a payment has been approved its destination is fixed, as in a real payday.
      if (person.leg !== "waiting" || (action.person === "maya" && state.mayaReady)) return state;
      const minMicro = action.person === "maya" ? null : teammateMinimum(state, action.person, action.network).toString();
      return {
        ...state,
        people: patch(action.person, { network: action.network, minMicro }),
        cardPlan: action.person === "maya" && action.network === "base" ? null : state.cardPlan,
      };
    }
    case "planCard":
      return state.funded ? state : { ...state, cardSkipped: false, cardPlan: action.cents === null ? null : action.cents.toString() };
    case "saveChoice":
      if (!personIn(state, "maya").network || personIn(state, "maya").leg !== "waiting") return state;
      return { ...state, mayaReady: true, people: patch("maya", { minMicro: netFor(state, "maya").toString() }) };
    case "agreeAgain":
      return stageFor(state, "maya") === "paused" ? { ...state, people: patch("maya", { minMicro: netFor(state, "maya").toString() }) } : state;
    case "reopenChoice":
      return personIn(state, "maya").leg === "waiting" ? { ...state, mayaReady: false, people: patch("maya", { minMicro: null }) } : state;
    case "setFee":
      return { ...state, feeMicro: action.micro.toString() };
    case "skipCard":
      return state.funded ? state : { ...state, cardPlan: null, cardSkipped: true };
    case "failLeo":
      return { ...state, failLeoOnce: action.on };
    case "loseMaya":
      return { ...state, loseMayaOnce: action.on };
    case "approve": {
      if (!canPay(state, action.person)) return state;
      const person = personIn(state, action.person);
      // A failed try is priced again. Nothing from it carries over.
      const feeMicro = (person.network === "solana" ? BigInt(state.feeMicro) : 0n).toString();
      return { ...state, people: patch(action.person, { leg: "signing", feeMicro, tries: person.tries + 1 }) };
    }
    case "advance": {
      const person = personIn(state, action.person);
      // Belongs to an earlier run, an earlier try or a step that already happened.
      if (action.run !== state.run || action.tries !== person.tries || action.from !== person.leg) return state;
      switch (person.leg) {
        case "signing":
          return { ...state, people: patch(person.id, { leg: "submitted" }) };
        case "submitted":
          if (person.id === "leo" && state.failLeoOnce) return { ...state, failLeoOnce: false, people: patch("leo", { leg: "failed", feeMicro: null }) };
          if (person.id === "maya" && state.loseMayaOnce) return { ...state, loseMayaOnce: false, people: patch("maya", { leg: "unknown" }) };
          return { ...state, people: patch(person.id, { leg: "confirming" }) };
        case "confirming":
          return { ...state, people: patch(person.id, { leg: "received" }) };
        default:
          return state;
      }
    }
    case "check":
      // Looking again finds the first payment. It never makes a second one.
      return personIn(state, action.person).leg === "unknown" ? { ...state, people: patch(action.person, { leg: "confirming" }) } : state;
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
        card: { balanceCents: (before + credit).toString(), frozen: state.card?.frozen ?? false, events: [...(state.card?.events ?? []), { kind: "load", cents: credit.toString() }] },
      };
    }
    case "purchase": {
      if (!state.card) return state;
      const balance = BigInt(state.card.balanceCents);
      const reason = state.card.frozen ? "frozen" : balance < PURCHASE_CENTS ? "balance" : undefined;
      const event: CardEvent = { kind: reason ? "declined" : "purchase", cents: PURCHASE_CENTS.toString(), ...(reason ? { reason } : {}) };
      return { ...state, card: { ...state.card, balanceCents: (reason ? balance : balance - PURCHASE_CENTS).toString(), events: [...state.card.events, event] } };
    }
    case "freeze":
      if (!state.card || state.card.frozen === action.frozen) return state;
      return { ...state, card: { ...state.card, frozen: action.frozen, events: [...state.card.events, { kind: action.frozen ? "frozen" : "unfrozen", cents: "0" }] } };
    case "secondPayday":
      // The card carries over exactly as Maya left it. Choices, approvals and prices all start again.
      return { ...initialDemo(splitOf(state), state.run + 1), round: state.round + 1, card: state.card };
    case "split":
      return initialDemo(action.split, state.run + 1);
    case "reset":
      return initialDemo(DEFAULT_SPLIT, state.run + 1);
  }
}
const splitOf = (state: DemoState) => Object.fromEntries(state.people.map((p) => [p.id, p.bps])) as Record<PersonId, number>;

/* ---------- what the sender may know ---------- */

export type LeadPerson = {
  id: PersonId;
  name: string;
  gross: bigint;
  /** Null until this person has sent their choice. */
  network: Network | null;
  fee: bigint | null;
  net: bigint | null;
  minimum: bigint | null;
  stage: PaymentStage;
  canPay: boolean;
};
export type LeadView = {
  round: number;
  total: bigint;
  people: LeadPerson[];
  /** Only payments that have arrived. */
  settled: { people: number; gross: bigint; fees: bigint; net: bigint };
  choseSolana: number;
  done: boolean;
};

/**
 * The only thing the sender’s screen is given. It’s built field by field, so
 * nothing about Maya’s card, purchases or wallet can reach it.
 */
export function leadView(state: DemoState): LeadView {
  const gross = grossAmounts(state);
  const people = state.people.map((p): LeadPerson => {
    const stage = stageFor(state, p.id);
    const known = stage !== "undecided";
    return {
      id: p.id, name: p.name, gross: gross[p.id], network: known ? p.network : null, fee: known ? feeFor(state, p.id) : null,
      net: known ? netFor(state, p.id) : null, minimum: known ? BigInt(p.minMicro!) : null, stage, canPay: canPay(state, p.id),
    };
  });
  const paid = people.filter((p) => p.stage === "received");
  return {
    round: state.round,
    total: DEMO_TOTAL,
    people,
    settled: { people: paid.length, gross: sum(paid.map((p) => p.gross)), fees: sum(paid.map((p) => p.fee!)), net: sum(paid.map((p) => p.net!)) },
    choseSolana: people.filter((p) => p.network === "solana").length,
    done: paid.length === people.length,
  };
}

/* ---------- one clear next thing to do ---------- */

export type Side = "maya" | "lead";
export type Guide = {
  /** 1 Maya chooses, 2 you pay, 3 Maya receives, 4 her card. */
  step: 1 | 2 | 3 | 4;
  side: Side;
  /** What to press, once you’re looking at the right screen. */
  label: string;
  /** What to press to get to that screen. */
  handover: string;
  /** Null while payments move by themselves. “submit” sends Maya’s form. */
  actions: DemoAction[] | "submit" | null;
};

const names = (people: LeadPerson[]) => people.map((p) => p.name).join(" and ");

export function guide(state: DemoState): Guide {
  const view = leadView(state);
  const maya = stageFor(state, "maya");
  const payable = view.people.filter((p) => p.canPay);
  const pay = (step: 2): Guide => ({
    step, side: "lead", handover: "Now pay the team", actions: payable.map((p) => ({ type: "approve", person: p.id })),
    label: payable.length === 3 ? "Pay all three" : payable.every((p) => p.stage === "failed") ? `Retry ${names(payable)}` : `Pay ${names(payable)}`,
  });

  if (maya === "undecided") return { step: 1, side: "maya", label: "Save my choice", handover: "Choose as Maya", actions: "submit" };
  if (view.people.some((p) => ["signing", "submitted", "confirming"].includes(p.stage))) return { step: 2, side: "lead", label: "Payments are moving", handover: "Watch them arrive", actions: null };
  if (maya === "unknown") return { step: 2, side: "lead", label: "Check on Maya’s payment", handover: "Check on it as the lead", actions: [{ type: "check", person: "maya" }] };
  if (payable.length > 0) return pay(2);
  if (maya === "paused") return { step: 1, side: "maya", label: `Accept ${formatUsdc(netFor(state, "maya"))}`, handover: "Ask Maya again", actions: [{ type: "agreeAgain" }] };

  const finish: Guide = { step: 4, side: "lead", label: "Run the next payday", handover: "See the team’s result", actions: [{ type: "secondPayday" }] };
  if (personIn(state, "maya").network === "base" || state.cardSkipped) return { ...finish, step: 3 };
  const see = "See what Maya got";
  if (!state.funded) {
    const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
    const possible = plan !== null && mayaOutcome(state, "solana", plan).cardProblem === null;
    return { step: 3, side: "maya", handover: see, label: possible ? `Put $${short(plan)} on the card` : "Skip the card", actions: [{ type: possible ? "fundCard" : "skipCard" }] };
  }
  const since = state.card!.events.slice(state.card!.events.findLastIndex((e) => e.kind === "load") + 1).map((e) => e.kind);
  const card = (label: string, action: DemoAction): Guide => ({ step: 4, side: "maya", handover: see, label, actions: [action] });
  if (since.length === 0 && !state.card!.frozen) return card(`Spend $${formatCents(PURCHASE_CENTS)}`, { type: "purchase" });
  if (!state.card!.frozen && !since.includes("frozen")) return card("Freeze the card", { type: "freeze", frozen: true });
  if (state.card!.frozen && since.at(-1) !== "declined") return card("Try to spend again", { type: "purchase" });
  return finish;
}
const short = (cents: bigint) => formatCents(cents).replace(/\.00$/, "");

/** Only accepts a saved state this version wrote. Anything else starts over. */
export function restoreDemo(text: string | null): DemoState | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as DemoState;
    if (value.version !== 5 || value.people?.length !== 3 || !Number.isInteger(value.run)) return null;
    leadView(value);
    if (value.cardPlan !== null) BigInt(value.cardPlan);
    if (value.card) BigInt(value.card.balanceCents);
    // A wallet that was open when the page closed sent nothing. A payment that was sent keeps going.
    return { ...value, people: value.people.map((p) => (p.leg === "signing" ? { ...p, leg: "waiting", feeMicro: null } : p)) };
  } catch {
    return null;
  }
}
