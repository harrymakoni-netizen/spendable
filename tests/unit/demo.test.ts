import { describe, expect, it } from "vitest";
import {
  allReceived, canPay, demoReducer, guide, initialDemo, leadView, mayaWallet, netFor, pendingMoves, personIn, RAISED_FEE, restoreDemo, stageFor, USUAL_FEE,
  type DemoAction, type DemoState, type PersonId,
} from "@/domain/demo";
import { formatUsdc, parseCents } from "@/domain/money";
import { MOVED, recipientText, senderText, stageOf, type PaymentStage } from "@/domain/progress";

const run = (state: DemoState, ...actions: DemoAction[]) => actions.reduce(demoReducer, state);
/** Lets every payment move until nothing is left to happen by itself. */
const settle = (state: DemoState): DemoState => {
  const [move] = pendingMoves(state);
  return move ? settle(demoReducer(state, move.action)) : state;
};
const approveAll: DemoAction[] = (["tari", "maya", "leo"] as PersonId[]).map((person) => ({ type: "approve", person }));
const pick = (network: "base" | "solana"): DemoAction => ({ type: "choose", person: "maya", network });
const save: DemoAction = { type: "saveChoice" };
const plan = (amount: string): DemoAction => ({ type: "planCard", cents: parseCents(amount) });
const pay = (state: DemoState) => settle(run(state, ...approveAll));

describe("guided example", () => {
  it("runs Maya’s whole story to the cent", () => {
    let s = pay(run(initialDemo(), pick("solana"), plan("100"), save));
    expect(allReceived(s)).toBe(true);
    expect(formatUsdc(mayaWallet(s))).toBe("359.00"); // nothing on a card until she says so
    s = run(s, { type: "fundCard" });
    expect(formatUsdc(mayaWallet(s))).toBe("245.05");
    s = run(s, { type: "purchase" });
    expect([s.card!.balanceCents, formatUsdc(mayaWallet(s)), s.funded!.creditCents]).toEqual(["8750", "245.05", "10000"]);
    s = run(s, { type: "freeze", frozen: true }, { type: "purchase" });
    expect([s.card!.balanceCents, formatUsdc(mayaWallet(s))]).toEqual(["8750", "245.05"]);
    expect(s.card!.events.at(-1)).toMatchObject({ kind: "declined", reason: "frozen" });
    const view = leadView(s);
    expect([view.choseSolana, formatUsdc(view.settled.gross), formatUsdc(view.settled.fees), formatUsdc(view.settled.net)]).toEqual([2, "1,200.00", "2.00", "1,198.00"]);

    // Next payday: same card, still frozen as she left it, fresh choices, no second issuance.
    s = run(s, { type: "secondPayday" });
    expect(personIn(s, "maya").network).toBeNull();
    expect(s.card!.frozen).toBe(true);
    s = run(pay(run(s, pick("solana"), plan("100"), save)), { type: "fundCard" });
    expect([formatUsdc(mayaWallet(s)), s.funded!.issueCents, s.card!.balanceCents]).toEqual(["255.10", "0", "18750"]);
    expect(run(s, { type: "fundCard" })).toBe(s); // pressing twice changes nothing
  });

  it("says why a purchase was declined", () => {
    let s = run(pay(run(initialDemo(), pick("solana"), plan("5"), save)), { type: "fundCard" }, { type: "purchase" });
    expect(s.card!.events.at(-1)).toMatchObject({ kind: "declined", reason: "balance" });
    s = run(s, { type: "freeze", frozen: true }, { type: "purchase" });
    expect(s.card!.events.at(-1)).toMatchObject({ kind: "declined", reason: "frozen" });
  });

  it.each([["base", "base", "base", 0], ["solana", "solana", "solana", 3], ["solana", "base", "base", 1]] as const)("counts %s %s %s as %i on Solana", (tari, maya, leo, count) => {
    const s = pay(run(initialDemo(), { type: "choose", person: "tari", network: tari }, pick(maya), save, { type: "choose", person: "leo", network: leo }));
    expect(leadView(s).choseSolana).toBe(count);
    expect(leadView(s).settled.net).toBe(1_200_000_000n - BigInt(count) * 1_000_000n);
  });

  it("pays Tari and Maya once when Leo’s fails, and counts only what arrived", () => {
    let s = pay(run(initialDemo(), pick("solana"), save, { type: "failLeo", on: true }));
    expect(s.people.map((p) => p.leg)).toEqual(["received", "received", "failed"]);
    expect(leadView(s)).toMatchObject({ done: false, settled: { people: 2, gross: 960_000_000n, fees: 2_000_000n, net: 958_000_000n } });
    expect([canPay(s, "tari"), canPay(s, "maya"), canPay(s, "leo")]).toEqual([false, false, true]);
    expect(guide(s)).toMatchObject({ label: "Retry Leo", actions: [{ type: "approve", person: "leo" }] });
    s = pay(s); // tries to pay everyone again
    expect(s.people.map((p) => p.tries)).toEqual([1, 1, 2]);
    expect(leadView(s).settled.net).toBe(1_198_000_000n);
  });

  it("ignores events left over from before a restart or an earlier try", () => {
    const moving = run(initialDemo(), pick("solana"), save, ...approveAll);
    const stale = pendingMoves(moving).map((m) => m.action);
    let s = run(moving, { type: "reset" });
    expect(pendingMoves(s)).toEqual([]);
    s = run(s, pick("solana"), save, ...approveAll); // the very same payments, straight away
    expect(run(s, ...stale)).toBe(s);
    const failed = settle(run(initialDemo(), { type: "failLeo", on: true }, { type: "approve", person: "leo" }));
    const retried = run(failed, { type: "approve", person: "leo" });
    expect(run(retried, { type: "advance", person: "leo", run: 1, tries: 1, from: "signing" })).toBe(retried);
  });

  it("ignores moves that a real payday wouldn’t allow", () => {
    const start = initialDemo();
    expect(run(start, save).mayaReady).toBe(false); // nothing chosen yet
    expect(run(start, pick("solana"), { type: "approve", person: "maya" }).people[1]!.leg).toBe("waiting"); // chosen, not sent
    expect(run(start, pick("solana"), plan("100"), save, { type: "fundCard" }).card).toBeNull(); // not paid yet
    expect(personIn(run(start, pick("solana"), save, pick("base")), "maya").network).toBe("solana"); // has to reopen it first
    expect(personIn(run(start, pick("solana"), save, { type: "reopenChoice" }, pick("base")), "maya").network).toBe("base");
    const paid = pay(run(start, pick("solana"), save));
    expect(run(paid, { type: "reopenChoice" }).mayaReady).toBe(true); // too late
    expect(run(paid, plan("350"), { type: "fundCard" }).card).toBeNull(); // can’t afford it
    expect(netFor(paid, "maya")).toBe(359_000_000n);
  });

  it("lets the lead pay the others while Maya is still deciding", () => {
    const s = pay(initialDemo());
    expect(s.people.map((p) => p.leg)).toEqual(["received", "waiting", "received"]);
    expect(allReceived(pay(run(s, pick("base"), save)))).toBe(true);
  });

  it("restores only its own saved state, and never forgets a payment that was sent", () => {
    const opened = run(initialDemo(), pick("solana"), save, { type: "approve", person: "maya" });
    expect(personIn(restoreDemo(JSON.stringify(opened))!, "maya").leg).toBe("waiting"); // nothing was signed
    const sent = run(opened, pendingMoves(opened)[0]!.action);
    const back = restoreDemo(JSON.stringify(sent))!;
    expect([personIn(back, "maya").leg, canPay(back, "maya")]).toEqual(["submitted", false]);
    expect(personIn(settle(back), "maya").leg).toBe("received");
    for (const bad of [null, "", "{", "{}", JSON.stringify({ ...sent, version: 4 }), JSON.stringify({ ...sent, cardPlan: "x" })]) expect(restoreDemo(bad)).toBeNull();
  });
});

describe("a fee that moves after Maya agreed", () => {
  const agreed = run(initialDemo(), pick("solana"), save, { type: "setFee", micro: RAISED_FEE });

  it("pauses Maya at 358 and leaves everyone else payable", () => {
    expect(stageFor(agreed, "maya")).toBe("paused");
    expect(leadView(agreed).people[1]).toMatchObject({ net: 358_000_000n, minimum: 359_000_000n, canPay: false });
    expect(guide(agreed).label).toBe("Pay Tari and Leo");
    const others = pay(agreed);
    expect(others.people.map((p) => p.leg)).toEqual(["received", "waiting", "received"]);
    expect(guide(others)).toMatchObject({ side: "maya", label: "Accept 358.00" });
  });
  it("adds up what really happened: she accepts, or the fee goes back", () => {
    expect(leadView(pay(run(agreed, { type: "agreeAgain" }))).settled).toMatchObject({ fees: 4_000_000n, net: 1_196_000_000n });
    expect(leadView(pay(run(agreed, { type: "setFee", micro: USUAL_FEE }))).settled).toMatchObject({ fees: 2_000_000n, net: 1_198_000_000n });
    // Tari and Leo paid at the higher fee, Maya after it dropped.
    expect(leadView(pay(run(pay(agreed), { type: "setFee", micro: USUAL_FEE }))).settled).toMatchObject({ fees: 3_000_000n, net: 1_197_000_000n });
  });
  it("can’t change a payment that’s already approved", () => {
    const paid = pay(run(initialDemo(), pick("solana"), save));
    expect(leadView(run(paid, { type: "setFee", micro: RAISED_FEE }))).toEqual(leadView(paid));
  });
});

describe("a payment nobody can account for yet", () => {
  it("can be checked but never sent again", () => {
    const lost = pay(run(initialDemo(), pick("solana"), save, { type: "loseMaya", on: true }));
    expect(stageFor(lost, "maya")).toBe("unknown");
    expect(run(lost, { type: "approve", person: "maya" })).toBe(lost);
    expect(leadView(lost).settled.net).toBe(839_000_000n);
    const found = settle(run(lost, { type: "check", person: "maya" }));
    expect([personIn(found, "maya").leg, personIn(found, "maya").tries]).toEqual(["received", 1]);
  });
});

describe("what the sender is told", () => {
  it("doesn’t change by a single byte, whatever Maya does with her card", () => {
    const text = (s: DemoState) => JSON.stringify(leadView(s), (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v));
    const waiting = run(initialDemo(), pick("solana"), save);
    expect(text(run(initialDemo(), pick("solana"), plan("100"), save))).toBe(text(waiting));
    let s = pay(run(initialDemo(), pick("solana"), plan("100"), save));
    const before = text(s);
    for (const action of [{ type: "fundCard" }, { type: "purchase" }, { type: "freeze", frozen: true }, { type: "purchase" }] as DemoAction[]) {
      s = run(s, action);
      expect(text(s)).toBe(before);
    }
    expect(before).not.toMatch(/card|frozen|purchase|funded|wallet/i);
  });
  it("doesn’t learn Maya’s network until she sends it", () => {
    expect(leadView(run(initialDemo(), pick("solana"), plan("100"))).people[1]).toMatchObject({ network: null, net: null, stage: "undecided" });
  });
});

describe("payment stages", () => {
  const stages = Object.keys(MOVED) as PaymentStage[];
  it("say “nothing has been sent” only when that’s certain", () => {
    for (const stage of stages) for (const chain of ["base", "solana"] as const) {
      const { title, body } = recipientText(stage, chain);
      expect(/nothing has been sent/i.test(`${title} ${body}`), stage).toBe(["undecided", "with_sender", "paused", "signing"].includes(stage));
      if (MOVED[stage] !== false) expect(`${title} ${body}`).not.toMatch(/nothing has been sent|no money moved/i);
      expect(senderText(stage, chain)).toBeTruthy();
    }
  });
  it("come from stored facts for real payments", () => {
    const facts = { received: false, agreed: true, locked: true, attempt: null, attention: false };
    expect(stageOf({ ...facts, locked: false })).toBe("with_sender");
    expect(stageOf(facts)).toBe("signing");
    expect(stageOf({ ...facts, attempt: "rejected" })).toBe("signing");
    expect(stageOf({ ...facts, attempt: "signature_requested" })).toBe("unknown");
    expect(stageOf({ ...facts, attempt: "submitted" })).toBe("submitted");
    for (const attempt of ["source_confirmed", "attested", "delivering"] as const) expect(stageOf({ ...facts, attempt })).toBe("confirming");
    expect(stageOf({ ...facts, attempt: "needs_attention" })).toBe("unknown");
    expect(stageOf({ ...facts, attempt: "failed" })).toBe("failed");
    expect(stageOf({ ...facts, received: true, attempt: "received" })).toBe("received");
    expect(stageOf({ ...facts, agreed: false, locked: false, attention: true })).toBe("paused");
  });
});
