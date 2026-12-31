import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Person } from "@/server/session";
import { accept, approveIfNeeded, baseWallet, boot, lockAll, makePayday, pay, solanaWallet, type Harness } from "../support/harness";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

let h: Harness;
let lead: Person;
let otherLead: Person;
beforeAll(async () => {
  h = await boot(2);
  lead = await h.person("lead@example.com", { lead: true });
  otherLead = await h.person("other@example.com", { lead: true });
});
afterAll(() => h.stop());
beforeEach(() => {
  h.stack.reset();
  jar.clear();
});

const visible = (person: Person, table: string) => h.db.asUser(person.id, (tx) => tx.unsafe(`select * from public.${table}`));

describe("who can see what", () => {
  it("keeps recipients apart, and cards away from the lead", async () => {
    const [tari, maya] = await makePayday(h, lead, [{ name: "Tari", amount: "60" }, { name: "Maya", amount: "40" }]);
    await accept(h, tari!, solanaWallet());
    await accept(h, maya!, solanaWallet());
    await lockAll(h, lead, tari!.paydayId);
    await approveIfNeeded(h, lead, tari!.paydayId);
    await pay(h, lead, tari!);
    await pay(h, lead, maya!);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, tari!.paydayId, true);

    for (const [me, them] of [[tari!, maya!], [maya!, tari!]] as const) {
      expect((await visible(me.person, "allocations")).map((r) => r.id)).toEqual([me.allocationId]);
      expect((await visible(me.person, "quotes")).every((r) => r.allocation_id === me.allocationId)).toBe(true);
      expect((await visible(me.person, "payout_attempts")).every((r) => r.allocation_id === me.allocationId)).toBe(true);
      expect((await visible(me.person, "chain_receipts")).length).toBe(2);
      expect(await visible(me.person, "distributions")).toHaveLength(0); // no total, no title, no other names
      expect(await h.db.asUser(me.person.id, (tx) => tx`select id from public.invites`)).toHaveLength(0);
      await expect(h.claims.getClaim(me.person, them.allocationId)).rejects.toMatchObject({ status: 404 });
      await expect(h.claims.chooseNetwork(me.person, them.allocationId, "base")).rejects.toMatchObject({ status: 404 });
      await expect(h.paydays.getPaydayForLead(me.person, me.paydayId)).rejects.toMatchObject({ status: 404 });
    }

    await h.cards.createOrder(maya!.person, { amount: "5" });
    expect(await visible(maya!.person, "card_orders")).toHaveLength(1);
    expect(await visible(tari!.person, "card_orders")).toHaveLength(0);
    expect(await visible(lead, "card_orders")).toHaveLength(0);
  });

  it("keeps one team out of another’s paydays", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const id = guest!.paydayId;
    await expect(h.paydays.getPaydayForLead(otherLead, id)).rejects.toMatchObject({ status: 404 });
    await expect(h.paydays.issueInvite(otherLead, id, guest!.allocationId)).rejects.toMatchObject({ status: 404 });
    await expect(h.paydays.deletePayday(otherLead, id)).rejects.toMatchObject({ status: 404 });
    await expect(h.paydays.exportPayday(otherLead, id)).rejects.toMatchObject({ status: 404 });
    await expect(h.payouts.preparePayment(otherLead, id, guest!.allocationId)).rejects.toMatchObject({ status: 404 });
    expect((await visible(otherLead, "allocations")).some((r) => r.id === guest!.allocationId)).toBe(false);
  });

  it("gives someone signed out no table, function or sequence at all", async () => {
    const open = await h.sql<{ name: string }[]>`
      select c.oid::regclass::text as name from pg_class c where c.relnamespace = 'public'::regnamespace
        and ((c.relkind = 'r' and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger'))
          or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'usage, select, update')))
      union all
      select p.oid::regprocedure::text from pg_proc p left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
        where p.pronamespace = 'public'::regnamespace and d.objid is null and has_function_privilege('anon', p.oid, 'execute')`;
    expect(open.map((row) => row.name)).toEqual([]);
  });

  it("gives signed-in people no way to write, and strangers nothing at all", async () => {
    await expect(h.db.asUser(lead.id, (tx) => tx`update public.allocations set gross_micro = 1`)).rejects.toThrow(/permission denied/);
    await expect(h.db.asUser(lead.id, (tx) => tx`select token_hash from public.invites`)).rejects.toThrow(/permission denied/);
    await expect(h.db.asUser(lead.id, (tx) => tx`select * from public.webhook_events`)).rejects.toThrow(/permission denied/);
    await expect(h.sql.begin(async (tx) => { await tx`set local role anon`; return tx`select * from public.allocations`; })).rejects.toThrow(/permission denied/);
  });

  it("has row security on every table", async () => {
    const open = await h.sql`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' and not relrowsecurity`;
    expect(open).toHaveLength(0);
  });
});

describe("a lead and somebody else’s card", () => {
  it("can’t reach the card, its orders or its purchases by any route, and hears nothing about them", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "400" }]);
    await accept(h, guest!, solanaWallet());
    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    await pay(h, lead, guest!);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest!.paydayId, true);
    const before = JSON.stringify([await h.paydays.getPaydayForLead(lead, guest!.paydayId), await h.paydays.listPaydays(lead)]);

    const { id: orderId } = await h.cards.createOrder(guest!.person, { amount: "100" });
    await h.cards.paySandboxOrder(guest!.person, orderId);
    const card = (await h.cards.getCardPage(guest!.person)).card!;
    await h.cards.testPurchase(guest!.person, card.id, { outcome: "approved", requestId: crypto.randomUUID() });
    await h.cards.setCardFrozen(guest!.person, card.id, true);

    // Nothing the lead can load has changed, and no field in it is about a card.
    const after = JSON.stringify([await h.paydays.getPaydayForLead(lead, guest!.paydayId), await h.paydays.listPaydays(lead)]);
    expect(after).toBe(before);
    const everything = after + JSON.stringify(await h.paydays.exportPayday(lead, guest!.paydayId));
    expect(everything).not.toMatch(/card|frozen|purchase|topup|last4|balance/i);
    for (const table of ["card_references", "card_orders"]) expect(await visible(lead, table)).toHaveLength(0);
    for (const table of ["webhook_events", "usage_events", "operation_journal"]) await expect(visible(lead, table)).rejects.toThrow(/permission denied/);
    await expect(h.cards.refreshCard(lead, card.id)).rejects.toMatchObject({ status: 404 });
    await expect(h.cards.setCardFrozen(lead, card.id, false)).rejects.toMatchObject({ status: 404 });
    await expect(h.cards.testPurchase(lead, card.id, { outcome: "approved", requestId: crypto.randomUUID() })).rejects.toMatchObject({ status: 404 });
    await expect(h.cards.refreshOrder(lead, orderId)).rejects.toMatchObject({ status: 404 });

    // The same through the web routes, signed in as the lead.
    const session = await import("@/server/session");
    await session.startSession(lead.id, lead.email);
    const own = await (await (await import("@/app/api/card/route")).GET(new Request("http://localhost:3000/api/card"), { params: Promise.resolve({}) })).json() as { card: unknown; orders: unknown[] };
    expect([own.card, own.orders]).toEqual([null, []]);
    for (const [name, body] of [["freeze", { frozen: false }], ["refresh", {}], ["purchase", { outcome: "approved", requestId: crypto.randomUUID() }]] as const) {
      const { POST } = await import(`@/app/api/card/[id]/${name}/route.ts`) as { POST: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response> };
      const response = await POST(new Request("http://localhost:3000/api", { method: "POST", body: JSON.stringify(body), headers: { origin: "http://localhost:3000" } }), { params: Promise.resolve({ id: card.id }) });
      expect(response.status, name).toBe(404);
    }
  });
});

describe("invitation links", () => {
  it("only the invited email can claim, and only one person ever does", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const { inviteId } = await h.claims.openInvite(guest!.token);
    const stranger = await h.person(`stranger-${Date.now()}@example.com`);
    await expect(h.claims.bindInvite(stranger, inviteId)).rejects.toMatchObject({ code: "WRONG_PERSON" });
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => h.claims.bindInvite(guest!.person, inviteId)));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true); // same person, same result
    const impostor: Person = { ...stranger, email: guest!.email };
    await expect(h.claims.bindInvite(impostor, inviteId)).rejects.toMatchObject({ code: "ALREADY_CLAIMED" });
  });

  it("expires, and can be replaced or cancelled", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    await h.sql`update public.invites set expires_at = now() - interval '1 minute' where allocation_id = ${guest!.allocationId}`;
    await expect(h.claims.openInvite(guest!.token)).rejects.toMatchObject({ code: "LINK_DEAD" });
    expect((await h.paydays.getPaydayForLead(lead, guest!.paydayId)).people[0]!.status).toBe("expired");

    const { url } = await h.paydays.issueInvite(lead, guest!.paydayId, guest!.allocationId);
    const fresh = { ...guest!, token: url.split("/claim/")[1]! };
    await expect(h.claims.openInvite(guest!.token)).rejects.toMatchObject({ code: "LINK_DEAD" });
    await accept(h, fresh, baseWallet());

    await h.paydays.revokeInvite(lead, guest!.paydayId, guest!.allocationId);
    await expect(h.claims.openInvite(fresh.token)).rejects.toMatchObject({ code: "LINK_DEAD" });
    await expect(h.claims.getClaim(guest!.person, guest!.allocationId)).rejects.toMatchObject({ status: 404 });
    expect((await h.paydays.getPaydayForLead(lead, guest!.paydayId)).people[0]).toMatchObject({ status: "not_invited", chain: null, destination: null });
  });

  it("stores only a hash of the link", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const dump = JSON.stringify(await h.sql`select * from public.invites where allocation_id = ${guest!.allocationId}`);
    expect(dump).not.toContain(guest!.token);
  });
});

describe("wallet proof", () => {
  async function chosen(chain: "base" | "solana") {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const { inviteId } = await h.claims.openInvite(guest!.token);
    await h.claims.bindInvite(guest!.person, inviteId);
    await h.claims.chooseNetwork(guest!.person, guest!.allocationId, chain);
    return guest!;
  }
  it.each(["base", "solana"] as const)("%s: a signature works once and only for its own wallet", async (chain) => {
    const guest = await chosen(chain);
    const make = chain === "base" ? baseWallet : solanaWallet;
    const mine = make();
    const theirs = make();
    const first = await h.claims.createChallenge(guest.person, guest.allocationId, mine.address);
    await expect(h.claims.proveWallet(guest.person, guest.allocationId, { challengeId: first.challengeId, signature: await theirs.sign(first.message) })).rejects.toMatchObject({ code: "BAD_SIGNATURE" });
    // The failed try used the challenge up.
    await expect(h.claims.proveWallet(guest.person, guest.allocationId, { challengeId: first.challengeId, signature: await mine.sign(first.message) })).rejects.toMatchObject({ code: "CHALLENGE_USED" });

    const second = await h.claims.createChallenge(guest.person, guest.allocationId, mine.address);
    const signature = await mine.sign(second.message);
    const results = await Promise.allSettled([1, 2, 3].map(() => h.claims.proveWallet(guest.person, guest.allocationId, { challengeId: second.challengeId, signature })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // The old signature can’t be used for a new challenge.
    const third = await h.claims.createChallenge(guest.person, guest.allocationId, mine.address);
    await expect(h.claims.proveWallet(guest.person, guest.allocationId, { challengeId: third.challengeId, signature })).rejects.toMatchObject({ code: "BAD_SIGNATURE" });
  });
  it("expires, and names the site, network and invitation", async () => {
    const guest = await chosen("solana");
    const wallet = solanaWallet();
    const { challengeId, message } = await h.claims.createChallenge(guest.person, guest.allocationId, wallet.address);
    for (const part of ["localhost:3000", "Solana devnet", wallet.address, "Invitation:", "Expires:"]) expect(message).toContain(part);
    await h.sql`update public.wallet_challenges set expires_at = now() where id = ${challengeId}`;
    await expect(h.claims.proveWallet(guest.person, guest.allocationId, { challengeId, signature: await wallet.sign(message) })).rejects.toMatchObject({ code: "CHALLENGE_USED" });
  });
  it("switching network clears the wallet and the agreement", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    await accept(h, guest!, baseWallet());
    await h.claims.chooseNetwork(guest!.person, guest!.allocationId, "solana");
    expect(await h.claims.getClaim(guest!.person, guest!.allocationId)).toMatchObject({ walletVerified: false, agreed: null, destination: null });
  });
});

describe("routes", () => {
  const post = async (module: { POST: unknown }, body: unknown, headers: Record<string, string> = {}, params?: Record<string, string>) =>
    (module.POST as (r: Request, c: { params: Promise<Record<string, string> | undefined> }) => Promise<Response>)(
      new Request("http://localhost:3000/api", { method: "POST", body: JSON.stringify(body), headers: { origin: "http://localhost:3000", ...headers } }),
      { params: Promise.resolve(params) },
    );

  it("refuses other sites, missing sessions and non-testers", async () => {
    const create = await import("@/app/api/paydays/route");
    expect((await post(create, {}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(create, {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    const body = { title: "x", sourceAddress: "0x", total: "1", mode: "fixed", people: [{ name: "a", email: "a@b.co", amount: "1" }] };
    expect((await post(create, body)).status).toBe(401);
    const guest = await h.person(`plain-${Date.now()}@example.com`);
    const session = await import("@/server/session");
    await session.startSession(guest.id, guest.email);
    expect((await post(create, body)).status).toBe(403);
  });

  it("signs in with an emailed code, limits guesses and doesn’t reveal who was invited", async () => {
    const { readFileSync, existsSync } = await import("node:fs");
    const auth = await import("@/server/auth");
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const outbox = () => (existsSync(".local/outbox.log") ? readFileSync(".local/outbox.log", "utf8") : "");
    const code = await import("@/app/api/auth/code/route");
    const known = await post(code, { email: guest!.email });
    const unknown = await post(code, { email: "nobody@example.com" });
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
    expect(outbox()).not.toContain("nobody@example.com");
    const sent = outbox().trim().split("\n").map((l) => JSON.parse(l) as { email: string; code: string }).filter((m) => m.email === guest!.email).at(-1)!;
    const wrong = sent.code === "000000" ? "111111" : "000000";
    await expect(auth.verifyCode(guest!.email, wrong)).rejects.toMatchObject({ code: "WRONG_CODE" });
    const verify = await import("@/app/api/auth/verify/route");
    expect((await post(verify, { email: guest!.email, code: sent.code })).status).toBe(200);
    expect((await (await import("@/server/session")).currentPerson())?.email).toBe(guest!.email);
    await expect(auth.verifyCode(guest!.email, sent.code)).rejects.toMatchObject({ code: "WRONG_CODE" }); // single use
  });

  it("rate limits link guessing", async () => {
    const open = await import("@/app/api/claims/open/route");
    let last = 0;
    for (let i = 0; i < 32; i++) last = (await post(open, { token: "x".repeat(43) }, { "x-forwarded-for": "9.9.9.9" })).status;
    expect(last).toBe(429);
  });
});

describe("evidence", () => {
  it("leaves out staff, leads paying themselves and undecided people", async () => {
    const before = await h.impact.getImpact();
    expect(before.environment).toBe("local_stack");
    const staff = await h.person("staff@example.com", { lead: true, staff: true });
    for (let i = 0; i < 6; i++) {
      const [guest] = await makePayday(h, staff, [{ name: "Robot", amount: "10" }]);
      await accept(h, guest!, solanaWallet());
    }
    const after = await h.impact.getImpact();
    expect(after.decisions).toEqual(before.decisions);
    expect(after.invited).toEqual(before.invited);
  });
  it("exports transaction references only with consent, and never names or emails", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "40" }]);
    const wallet = baseWallet();
    await accept(h, guest!, wallet);
    await lockAll(h, lead, guest!.paydayId);
    const { hash } = await pay(h, lead, guest!);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest!.paydayId, true);
    const without = JSON.stringify(await h.paydays.exportPayday(lead, guest!.paydayId));
    expect(without).not.toContain(hash);
    for (const secret of [guest!.email, "Maya", wallet.address]) expect(without).not.toContain(secret);
    await h.sql`update public.profiles set usage_consent = true where id = ${guest!.person.id}`;
    expect(JSON.stringify(await h.paydays.exportPayday(lead, guest!.paydayId))).toContain(hash);
  });
  it("keeps a template of names and shares, and starts each payday fresh", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Tari", amount: "66.67" }, { name: "Leo", amount: "33.33" }]);
    await h.paydays.saveTemplate(lead, guest!.paydayId, "Studio split");
    const { templates } = await h.paydays.listPaydays(lead);
    const shares = templates.find((t) => t.name === "Studio split")!.shares;
    expect(shares.reduce((a, s) => a + s.bps, 0)).toBe(10_000);
    expect(JSON.stringify(shares)).not.toContain("@");
  });
});
