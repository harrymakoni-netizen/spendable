import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Person } from "@/server/session";
import { accept, agreeNow, approveIfNeeded, baseWallet, boot, lockAll, makePayday, pay, solanaWallet, WEBHOOK_SECRET, type Guest, type Harness } from "../support/harness";

let h: Harness;
let lead: Person;
const guests: Guest[] = [];

async function payday(who: Person, people: { name: string; amount: string }[], wallets: ReturnType<typeof solanaWallet>[]) {
  const made = await makePayday(h, who, people);
  for (const [i, g] of made.entries()) await accept(h, g, wallets[i]!);
  await lockAll(h, who, made[0]!.paydayId);
  await approveIfNeeded(h, who, made[0]!.paydayId);
  for (const g of made) await pay(h, who, g);
  await h.mine(6);
  await h.payouts.reconcilePayday(who, made[0]!.paydayId, true);
  return made;
}
const five = ["A", "B", "C", "D", "E"].map((name) => ({ name, amount: "20" }));
const figures = async () => {
  return { ...(await h.impact.getImpact()), asOf: "" };
};

beforeAll(async () => {
  h = await boot(5);
  lead = await h.person("lead@example.com", { lead: true });
  guests.push(...(await payday(lead, five, five.map(() => solanaWallet()))));
  guests.push(...(await payday(lead, five, five.map(() => baseWallet()))));
}, 120_000);
afterAll(() => h.stop());

describe("activity figures", () => {
  it("counts people whose payments we verified", async () => {
    const seen = await figures();
    expect(seen).toMatchObject({ environment: "local_stack", invited: 10, decisions: 10, choseSolana: 5, settledBase: 5, settledSolana: 5, cardOrders: 0, repeatTeams: null });
    expect(seen.netSolanaMicro).toBe(50_000_000n); // about 95, rounded down
  });

  it("doesn’t move for repeated clicks, repeated checks or repeated provider events", async () => {
    const before = await figures();
    const guest = guests[0]!;
    for (let i = 0; i < 3; i++) {
      await h.claims.openInvite(guest.token);
      await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    }
    await h.payouts.reconcileDue();
    const { id } = await h.cards.createOrder(guest.person, { amount: "5" });
    await h.cards.paySandboxOrder(guest.person, id);
    const [order] = await h.sql`select provider_payment_id from public.card_orders where id = ${id}`;
    for (const event of ["evt_same", "evt_same", "evt_other"]) {
      const raw = new TextEncoder().encode(JSON.stringify({ id: event, type: "payment.completed", livemode: false, data: { payment: { id: order!.provider_payment_id } } }));
      await h.webhooks.acceptVibedWebhook(raw, createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex"));
      await h.webhooks.processWebhooks();
    }
    // One person now has one finished order. That’s too few to show, and nothing else changed.
    expect(await figures()).toEqual({ ...before, cardOrders: null });
  });

  it("keeps a person’s first decision, however often they decide again", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "F", amount: "20" }]);
    const count = async () => (await h.sql`select count(distinct recipient_id)::int as n from public.allocations where agreed_at is not null`)[0]!.n as number;
    const before = await count();
    await accept(h, guest!, baseWallet());
    for (const wallet of [solanaWallet(), baseWallet()]) {
      await h.claims.chooseNetwork(guest!.person, guest!.allocationId, wallet.chain);
      const { challengeId, message } = await h.claims.createChallenge(guest!.person, guest!.allocationId, wallet.address);
      await h.claims.proveWallet(guest!.person, guest!.allocationId, { challengeId, signature: await wallet.sign(message) });
      await agreeNow(h, guest!);
      await agreeNow(h, guest!);
    }
    expect(await count()).toBe(before + 1);
    const events = await h.sql`select name, count(*)::int as n from public.usage_events where allocation_id = ${guest!.allocationId} group by name`;
    expect(events.every((e) => e.n === 1)).toBe(true);
    await h.paydays.deletePayday(lead, guest!.paydayId);
  });

  it("leaves out staff runs, self-payments and a status with no receipt behind it", async () => {
    const before = await figures();
    const staff = await h.person("staff@example.com", { lead: true, staff: true });
    await payday(staff, five, five.map(() => solanaWallet()));
    // A lead on the same payday as somebody else, paying themselves.
    const [own] = await makePayday(h, lead, [{ name: "Me", amount: "20" }]);
    await h.sql`update public.allocations set email = ${lead.email} where id = ${own!.allocationId}`;
    await accept(h, { ...own!, person: lead }, solanaWallet());
    // Someone marks a payment as received by hand.
    const [forged] = await makePayday(h, lead, [{ name: "Forged", amount: "20" }]);
    await h.sql`update public.allocations set recipient_id = ${forged!.person.id}, chain = 'solana', received_at = now(), received_net_micro = 20000000 where id = ${forged!.allocationId}`;
    const after = await figures();
    expect([after.decisions, after.choseSolana, after.settledSolana, after.netSolanaMicro]).toEqual([before.decisions, before.choseSolana, before.settledSolana, before.netSolanaMicro]);
  });
});

describe("the public proof page", () => {
  it("shows staff demonstrations only when both sides agreed, and nothing private", async () => {
    const proof = await import("@/server/proof");
    expect((await proof.getProof()).payments).toHaveLength(0);
    const boss = await h.person("boss@example.com", { lead: true, staff: true });
    const [shown] = await payday(boss, [{ name: "Demo person", amount: "50" }], [solanaWallet()]);
    const consent = (id: string) => h.sql`update public.profiles set is_staff = true, public_proof_consent_at = now() where id = ${id}`;
    await consent(boss.id);
    expect((await proof.getProof()).payments).toHaveLength(0); // the person paid hasn’t agreed
    await consent(shown!.person.id);
    const { id } = await h.cards.createOrder({ ...shown!.person, isStaff: true }, { amount: "20" });
    await h.cards.paySandboxOrder(shown!.person, id);
    const seen = await proof.getProof();
    expect(seen.payments).toHaveLength(1);
    expect(seen.payments[0]!.timeline.filter((s) => s.tx).every((s) => s.tx!.verified)).toBe(true);
    expect(seen.orders[0]!.events.map((e) => e.text)).toEqual(["Order created with Vibed", "Asked the sandbox to act as if it was paid", "Card read back from Vibed with the new balance"]);
    const [order] = await h.sql`select provider_payment_id from public.card_orders where id = ${id}`;
    const [card] = await h.sql`select provider_card_id from public.card_references where user_id = ${shown!.person.id}`;
    const text = JSON.stringify(seen);
    for (const secret of [boss.email, shown!.email, shown!.token, "Demo person", "Website redesign", order!.provider_payment_id, card!.provider_card_id, id]) expect(text).not.toContain(secret);

    // Someone from the pilot can never appear, even with the flag set on their account.
    await h.sql`update public.profiles set public_proof_consent_at = now() where id in (${lead.id}, ${guests[0]!.person.id})`;
    expect((await proof.getProof()).payments).toHaveLength(1);
  });
});
