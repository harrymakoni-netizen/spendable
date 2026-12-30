import { describe, expect, it } from "vitest";
import { allReceived, canPay, demoReducer, initialDemo, mayaWallet, netFor, personIn, restoreDemo, summarize, type DemoAction, type DemoState, type PersonId } from "@/domain/demo";
import { formatUsdc, parseCents } from "@/domain/money";

const run = (state: DemoState, ...actions: DemoAction[]) => actions.reduce(demoReducer, state);
const payAll: DemoAction[] = (["tari", "maya", "leo"] as PersonId[]).flatMap((person) => [{ type: "approve", person }, { type: "settle", person }] as DemoAction[]);
const pick = (network: "base" | "solana"): DemoAction => ({ type: "choose", person: "maya", network });
const save: DemoAction = { type: "saveChoice" };
const plan = (amount: string): DemoAction => ({ type: "planCard", cents: parseCents(amount) });

describe("guided example", () => {
  it("runs Maya’s whole story to the cent", () => {
    let s = run(initialDemo(), pick("solana"), plan("100"), save, ...payAll);
    expect(allReceived(s)).toBe(true);
    expect(formatUsdc(mayaWallet(s))).toBe("359.00"); // nothing on a card until she says so
    s = run(s, { type: "fundCard" });
    expect(formatUsdc(mayaWallet(s))).toBe("245.05");
    s = run(s, { type: "purchase" });
    expect(s.card!.balanceCents).toBe("8750");
    s = run(s, { type: "freeze", frozen: true }, { type: "purchase" });
    expect(s.card!.balanceCents).toBe("8750");
    expect(s.card!.events.at(-1)!.kind).toBe("declined");
    const total = summarize(s);
    expect([total.choseSolana, formatUsdc(total.gross), formatUsdc(total.net), formatUsdc(total.cardCredit), formatUsdc(total.cardCosts)]).toEqual([2, "1,200.00", "1,198.00", "100.00", "13.95"]);

    // Next payday: same card, fresh choices, no issuance.
    s = run(s, { type: "secondPayday" });
    expect(personIn(s, "maya").network).toBeNull();
    s = run(s, pick("solana"), plan("100"), save, ...payAll, { type: "fundCard" });
    expect(formatUsdc(mayaWallet(s))).toBe("255.10");
    expect(s.funded!.issueCents).toBe("0");
    expect(s.card!.balanceCents).toBe("18750");
  });

  it.each([["base", "base", "base", 0], ["solana", "solana", "solana", 3], ["solana", "base", "base", 1]] as const)("counts %s %s %s as %i on Solana", (tari, maya, leo, count) => {
    const s = run(initialDemo(), { type: "choose", person: "tari", network: tari }, pick(maya), { type: "choose", person: "leo", network: leo });
    expect(summarize(s).choseSolana).toBe(count);
    expect(formatUsdc(summarize(s).net)).toBe(formatUsdc(1_200_000_000n - BigInt(count) * 1_000_000n));
  });

  it("keeps the other payments when Leo’s fails, then lets it be tried again", () => {
    let s = run(initialDemo(), pick("base"), save, { type: "failLeo", on: true }, ...payAll);
    expect(s.people.map((p) => p.leg)).toEqual(["received", "received", "failed"]);
    expect([allReceived(s), canPay(s, "leo"), canPay(s, "maya")]).toEqual([false, true, false]);
    s = run(s, { type: "approve", person: "leo" }, { type: "settle", person: "leo" });
    expect(allReceived(s)).toBe(true);
  });

  it("ignores moves that a real payday wouldn’t allow", () => {
    const start = initialDemo();
    expect(run(start, save).mayaReady).toBe(false); // nothing chosen yet
    expect(run(start, pick("solana"), { type: "approve", person: "maya" }).people[1]!.leg).toBe("waiting"); // chosen, not sent
    expect(run(start, pick("solana"), plan("100"), save, { type: "fundCard" }).card).toBeNull(); // not paid yet
    expect(personIn(run(start, pick("solana"), save, pick("base")), "maya").network).toBe("solana"); // has to reopen it first
    expect(personIn(run(start, pick("solana"), save, { type: "reopenChoice" }, pick("base")), "maya").network).toBe("base");
    const paid = run(start, pick("solana"), save, ...payAll);
    expect(run(paid, { type: "reopenChoice" }).mayaReady).toBe(true); // too late
    expect(run(paid, plan("350"), { type: "fundCard" }).card).toBeNull(); // can’t afford it
    expect(netFor(paid, "maya")).toBe(359_000_000n);
  });

  it("lets the lead pay the others while Maya is still deciding", () => {
    const s = run(initialDemo(), ...payAll);
    expect(s.people.map((p) => p.leg)).toEqual(["received", "waiting", "received"]);
    expect(allReceived(run(s, pick("base"), save, ...payAll))).toBe(true);
  });

  it("restores only its own saved state, and never invents a finished payment", () => {
    const mid = run(initialDemo(), pick("solana"), save, { type: "approve", person: "maya" });
    expect(personIn(restoreDemo(JSON.stringify(mid))!, "maya").leg).toBe("waiting");
    for (const bad of [null, "", "{", "{}", JSON.stringify({ ...mid, version: 1 }), JSON.stringify({ ...mid, cardPlan: "x" })]) expect(restoreDemo(bad)).toBeNull();
  });
});
