import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Person } from "@/server/session";
import { usdcAccountFor, parseSolanaAddress } from "@/providers/solana";
import { accept, agreeNow, approveIfNeeded, baseWallet, boot, lockAll, makePayday, pay, send, solanaWallet, usdcOf, type Harness } from "../support/harness";
import { leadAccount } from "../support/stack";

let h: Harness;
let lead: Person;
beforeAll(async () => {
  h = await boot(1);
  lead = await h.person("lead@example.com", { lead: true });
});
afterAll(() => h.stop());
beforeEach(() => h.stack.reset());

const status = async (paydayId: string) => (await h.paydays.getPaydayForLead(lead, paydayId)).people.map((p) => p.status);
const received = (address: string) => usdcAccountFor(parseSolanaAddress(address)).then((a) => h.stack.solanaBalances.get(a)?.amount ?? 0n);
const latest = async (allocationId: string) =>
  (await h.sql`select * from public.payout_attempts where allocation_id = ${allocationId} order by created_at desc limit 1`)[0]!;

describe("three people, two networks", () => {
  it("settles every leg and records evidence for each", async () => {
    const guests = await makePayday(h, lead, [{ name: "Tari", amount: "600" }, { name: "Maya", amount: "360" }, { name: "Leo", amount: "240" }]);
    const [tari, maya, leo] = [solanaWallet(), solanaWallet(), baseWallet()];
    await accept(h, guests[0]!, tari);
    await accept(h, guests[1]!, maya);
    await accept(h, guests[2]!, leo);
    const paydayId = guests[0]!.paydayId;
    expect(await status(paydayId)).toEqual(["verified", "verified", "verified"]);

    const review = await lockAll(h, lead, paydayId);
    expect(review.signatures).toBe(4); // three payments and one approval
    expect(review.problems).toEqual([]);

    const approval = await approveIfNeeded(h, lead, paydayId);
    expect(approval).toMatchObject({ needed: true, amount: 960_000_000n }); // Solana legs only, to the unit

    for (const guest of guests) await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, paydayId, true);
    expect(await status(paydayId)).toEqual(["received", "received", "received"]);

    expect(await usdcOf(h, leo.address)).toBe(240_000_000n);
    const view = await h.paydays.getPaydayForLead(lead, paydayId);
    expect(await received(maya.address)).toBe(BigInt(view.people[1]!.received!.net));
    expect(BigInt(view.people[1]!.received!.net)).toBeLessThan(360_000_000n);
    const receipts = await h.sql`
      select r.leg, r.chain, r.environment from public.chain_receipts r join public.payout_attempts p on p.id = r.attempt_id
      join public.allocations a on a.id = p.allocation_id where a.distribution_id = ${paydayId}`;
    expect(receipts.length).toBe(5); // Base: 3 sources. Solana: 2 deliveries.
    expect(receipts.every((r) => r.environment === "local_stack")).toBe(true);
    // Nothing is left approved beyond what was burned.
    expect((await h.payouts.prepareApproval(lead, paydayId)).needed).toBe(false);
  });
});

describe("never paying twice", () => {
  async function ready(wallet = solanaWallet(), amount = "50") {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount }]);
    await accept(h, guest!, wallet);
    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    return { guest: guest!, wallet };
  }
  const burnCount = async () => (await h.stack.reader.getLogs({ address: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA", fromBlock: 0n })).length;

  it("finds a payment whose browser died right after signing", async () => {
    const { guest } = await ready();
    const prepared = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
    await h.payouts.markSignatureRequested(lead, prepared.attemptId);
    await send(h, prepared.call); // hash never reported
    await expect(h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "ALREADY_SENT" });
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
  });

  it("won’t let the lead abandon a payment that exists", async () => {
    const { guest } = await ready();
    const prepared = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
    await h.payouts.markSignatureRequested(lead, prepared.attemptId);
    await send(h, prepared.call);
    const closed = await h.payouts.closeUnsent(lead, prepared.attemptId, "abandoned");
    expect(closed.closed).toBe(false);
    expect(closed.message).toMatch(/found this payment/);
  });

  it("lets a rejected signature be tried again, once the chain agrees", async () => {
    const { guest } = await ready();
    const first = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
    await h.payouts.markSignatureRequested(lead, first.attemptId);
    expect(await h.payouts.closeUnsent(lead, first.attemptId, "rejected")).toMatchObject({ closed: true });
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
  });

  it("makes the lead wait before giving up on a silent wallet", async () => {
    const { guest } = await ready();
    const first = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
    await h.payouts.markSignatureRequested(lead, first.attemptId);
    expect((await h.payouts.closeUnsent(lead, first.attemptId, "abandoned")).closed).toBe(false);
    await h.sql`update public.payout_attempts set signature_requested_at = now() - interval '2 minutes' where id = ${first.attemptId}`;
    expect((await h.payouts.closeUnsent(lead, first.attemptId, "abandoned")).closed).toBe(true);
    // The abandoned call lands late anyway. A second payment must be refused.
    await send(h, first.call);
    await expect(h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "ALREADY_SENT" });
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
  });

  it("holds through a slow attestation, a slow delivery and a slow finality without a second burn", async () => {
    const { guest, wallet } = await ready();
    const before = await burnCount();
    h.stack.controls.holdAttestation = true;
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect((await latest(guest.allocationId)).state).toBe("source_confirmed");
    await expect(h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "ALREADY_SENT" });
    await expect(h.payouts.unlockPayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "IN_PROGRESS" });

    Object.assign(h.stack.controls, { holdAttestation: false, holdForward: true });
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect((await latest(guest.allocationId)).state).toBe("attested");
    expect(await received(wallet.address)).toBe(0n);

    Object.assign(h.stack.controls, { holdForward: false, holdFinality: true });
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect((await latest(guest.allocationId)).state).toBe("delivering");
    expect(await status(guest.paydayId)).toEqual(["in_progress"]);

    h.stack.controls.holdFinality = false;
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
    expect(await burnCount()).toBe(before + 1);
  });

  it("finds the delivery that landed when Circle’s first one was replaced", async () => {
    const { guest, wallet } = await ready();
    h.stack.controls.replacedForward = true;
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
    expect(await received(wallet.address)).toBeGreaterThan(49_000_000n);
  });

  it("goes back to Circle when a named delivery never appears", async () => {
    const { guest } = await ready();
    Object.assign(h.stack.controls, { replacedForward: true, holdForward: true });
    await pay(h, lead, guest);
    await h.mine(6);
    const states = new Set<string>();
    for (let i = 0; i < 7; i++) {
      await h.payouts.reconcilePayday(lead, guest.paydayId, true);
      states.add((await latest(guest.allocationId)).state as string);
    }
    expect(states).toEqual(new Set(["delivering", "attested"]));
    await expect(h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "ALREADY_SENT" });
    Object.assign(h.stack.controls, { replacedForward: false, holdForward: false });
    for (let i = 0; i < 6; i++) await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
  });

  it("links a transaction only after checking it", async () => {
    const { guest } = await ready();
    h.stack.controls.holdForward = true;
    const { hash } = await pay(h, lead, guest); // sent, too few confirmations
    const txs = async () => (await h.paydays.getPaydayForLead(lead, guest.paydayId)).people[0]!.timeline.flatMap((s) => (s.tx ? [s.tx] : []));
    expect(await txs()).toEqual([{ chain: "base", hash, verified: false }]);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await txs()).toEqual([{ chain: "base", hash, verified: true }]);
    h.stack.controls.holdForward = false;
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    const claim = await h.claims.getClaim(guest.person, guest.allocationId);
    expect(claim.timeline.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done"]);
    expect(claim.timeline.at(-1)).toMatchObject({ micro: claim.receivedNet, tx: { chain: "solana", verified: true } });
    expect(claim.timeline.every((s) => s.at !== null)).toBe(true);
  });

  it("keeps the money safe and says so when Circle can’t deliver", async () => {
    const { guest } = await ready();
    h.stack.controls.failForward = true;
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    const attempt = await latest(guest.allocationId);
    expect([attempt.state, attempt.forward_state]).toEqual(["attested", "failed"]);
    expect(attempt.attestation).toMatch(/^0x/); // enough to finish by hand
    await expect(h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)).rejects.toMatchObject({ code: "ALREADY_SENT" });
  });

  it("stops at a delivery that reached the wrong person", async () => {
    const { guest } = await ready();
    h.stack.controls.misdeliver = true;
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await latest(guest.allocationId)).toMatchObject({ state: "needs_attention", last_error: expect.stringContaining("wrong recipient") });
    expect(await status(guest.paydayId)).toEqual(["needs_attention"]);
  });

  it("two tabs pressing pay at once get one payment", async () => {
    const { guest } = await ready();
    const results = await Promise.allSettled([1, 2, 3].map(() => h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId)));
    const ids = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.attemptId] : []));
    const opened = await Promise.allSettled(ids.map((id) => h.payouts.markSignatureRequested(lead, id)));
    expect(opened.filter((r) => r.status === "fulfilled").length).toBe(1);
  });

  it("ignores a made-up or borrowed transaction hash", async () => {
    const paid = await ready(baseWallet(), "10");
    const { hash } = await pay(h, lead, paid.guest);
    const other = await ready(baseWallet(), "10");
    const prepared = await h.payouts.preparePayment(lead, other.guest.paydayId, other.guest.allocationId);
    await h.payouts.markSignatureRequested(lead, prepared.attemptId);
    await h.payouts.submitHash(lead, prepared.attemptId, hash);
    expect(await latest(other.guest.allocationId)).toMatchObject({ state: "signature_requested", last_error: expect.stringContaining("wrong recipient") });
    expect(await status(other.guest.paydayId)).toEqual(["awaiting_signature"]);
  });

  it("one transaction can’t settle two paydays to the same wallet", async () => {
    const wallet = baseWallet();
    const a = await ready(wallet, "10");
    const b = await ready(wallet, "10");
    const first = await pay(h, lead, a.guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, a.guest.paydayId, true);
    const prepared = await h.payouts.preparePayment(lead, b.guest.paydayId, b.guest.allocationId);
    await h.payouts.markSignatureRequested(lead, prepared.attemptId);
    await h.payouts.submitHash(lead, prepared.attemptId, first.hash);
    expect(await latest(b.guest.allocationId)).toMatchObject({ state: "signature_requested", last_error: expect.stringContaining("already paid") });
  });

  it("records a revert as no money moved and allows a retry", async () => {
    const { guest } = await ready(solanaWallet(), "50");
    const prepared = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
    await h.payouts.markSignatureRequested(lead, prepared.attemptId);
    await send(h, { to: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", data: `0x095ea7b3${"0".repeat(24)}8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA${"0".repeat(64)}` }); // allowance pulled
    const hash = await h.stack.wallet.sendTransaction({ to: prepared.call.to, data: prepared.call.data, gas: 300_000n });
    await h.stack.reader.waitForTransactionReceipt({ hash });
    await h.payouts.submitHash(lead, prepared.attemptId, hash);
    expect((await latest(guest.allocationId)).state).toBe("failed");
    await approveIfNeeded(h, lead, guest.paydayId);
    await pay(h, lead, guest);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guest.paydayId, true);
    expect(await status(guest.paydayId)).toEqual(["received"]);
  });
});

describe("partial success", () => {
  it("shows the leg that worked and the one that is stuck", async () => {
    const guests = await makePayday(h, lead, [{ name: "Tari", amount: "30" }, { name: "Leo", amount: "20" }]);
    await accept(h, guests[0]!, solanaWallet());
    await accept(h, guests[1]!, baseWallet());
    await lockAll(h, lead, guests[0]!.paydayId);
    await approveIfNeeded(h, lead, guests[0]!.paydayId);
    h.stack.controls.circleDown = false;
    const tari = await h.payouts.preparePayment(lead, guests[0]!.paydayId, guests[0]!.allocationId);
    await h.payouts.markSignatureRequested(lead, tari.attemptId);
    h.stack.controls.circleDown = true;
    await h.payouts.submitHash(lead, tari.attemptId, await send(h, tari.call));
    await pay(h, lead, guests[1]!);
    await h.mine(6);
    await h.payouts.reconcilePayday(lead, guests[0]!.paydayId, true);
    expect(await status(guests[0]!.paydayId)).toEqual(["in_progress", "received"]);
    expect((await latest(guests[0]!.allocationId)).last_error).toMatch(/Circle/);
    h.stack.controls.circleDown = false;
    await h.payouts.reconcilePayday(lead, guests[0]!.paydayId, true);
    expect(await status(guests[0]!.paydayId)).toEqual(["received", "received"]);
  });

  it("only pays people who are ready", async () => {
    const guests = await makePayday(h, lead, [{ name: "Tari", amount: "30" }, { name: "Leo", amount: "20" }]);
    await accept(h, guests[1]!, baseWallet());
    const review = await lockAll(h, lead, guests[0]!.paydayId);
    expect(review.items.map((i) => i.name)).toEqual(["Leo"]);
    expect(await status(guests[0]!.paydayId)).toEqual(["invited", "awaiting_signature"]);
  });
});

describe("price and consent", () => {
  it("refuses an expired quote at review and at the wallet", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await accept(h, guest!, solanaWallet());
    const review = await h.payouts.reviewPayday(lead, guest!.paydayId);
    const item = review.items[0]!;
    if (!item.ready) throw new Error("expected ready");
    await h.sql`update public.quotes set expires_at = now() - interval '1 second' where id = ${item.quoteId}`;
    await expect(h.payouts.lockPayments(lead, guest!.paydayId, { items: [item] })).rejects.toMatchObject({ code: "QUOTE_EXPIRED" });

    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    const prepared = await h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId);
    await h.sql`update public.quotes set expires_at = now() - interval '1 second' where allocation_id = ${guest!.allocationId}`;
    await expect(h.payouts.markSignatureRequested(lead, prepared.attemptId)).rejects.toMatchObject({ code: "QUOTE_EXPIRED" });
    // The wallet never opened, so a fresh price replaces it.
    await expect(h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId)).resolves.toMatchObject({ chain: "solana" });
  });

  it("goes back to the recipient when the fee passes their limit", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await accept(h, guest!, solanaWallet());
    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    h.stack.controls.forwardFee = 5_000_000;
    await expect(h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId)).rejects.toMatchObject({ code: "OVER_CAP" });
    expect(await status(guest!.paydayId)).toEqual(["needs_attention"]);
    await agreeNow(h, guest!);
    expect(await status(guest!.paydayId)).toEqual(["verified"]);
  });

  it("won’t open the wallet for a payment whose agreement was withdrawn from another tab", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await accept(h, guest!, solanaWallet());
    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    const stale = await h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId);
    // A second tab prices the payday again after the fee went up, so Maya has to say yes again.
    h.stack.controls.forwardFee = 5_000_000;
    await h.payouts.reviewPayday(lead, guest!.paydayId);
    expect(await status(guest!.paydayId)).toEqual(["needs_attention"]);
    await expect(h.payouts.markSignatureRequested(lead, stale.attemptId)).rejects.toMatchObject({ code: "CHANGED" });
    // Nor once she has agreed to something else, because the old call still carries the old terms.
    await h.claims.chooseNetwork(guest!.person, guest!.allocationId, "base");
    await expect(h.payouts.markSignatureRequested(lead, stale.attemptId)).rejects.toMatchObject({ code: "CHANGED" });
  });

  it("a slow price check can’t unlock a payment whose wallet was opened meanwhile", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await accept(h, guest!, solanaWallet());
    await lockAll(h, lead, guest!.paydayId);
    await approveIfNeeded(h, lead, guest!.paydayId);
    const prepared = await h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId);
    const { circle } = (await import("@/server/providers")).providers();
    const real = await circle.getFees(50_000_000n, true);
    const slow = vi.spyOn(circle, "getFees").mockImplementationOnce(async () => {
      await h.payouts.markSignatureRequested(lead, prepared.attemptId);
      return { ...real, forwardFee: 5_000_000n, maxFee: 5_000_000n };
    });
    await h.payouts.reviewPayday(lead, guest!.paydayId);
    slow.mockRestore();
    await expect(h.claims.chooseNetwork(guest!.person, guest!.allocationId, "base")).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("stops if the recipient changes something after the lead reviewed it", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await accept(h, guest!, solanaWallet());
    const review = await h.payouts.reviewPayday(lead, guest!.paydayId);
    const item = review.items[0]!;
    if (!item.ready) throw new Error("expected ready");
    await h.claims.chooseNetwork(guest!.person, guest!.allocationId, "base");
    await expect(h.payouts.lockPayments(lead, guest!.paydayId, { items: [item] })).rejects.toMatchObject({ code: "CHANGED" });
  });

  it("a changed amount needs a new yes, and a locked choice can’t move", async () => {
    const guests = await makePayday(h, lead, [{ name: "Tari", amount: "30" }, { name: "Leo", amount: "20" }]);
    await accept(h, guests[0]!, baseWallet());
    await accept(h, guests[1]!, baseWallet());
    const id = guests[0]!.paydayId;
    await expect(h.paydays.editAmounts(lead, id, { amounts: { [guests[0]!.allocationId]: "31" } })).rejects.toMatchObject({ code: "NOT_EXACT" });
    await h.paydays.editAmounts(lead, id, { amounts: { [guests[0]!.allocationId]: "31", [guests[1]!.allocationId]: "19" } });
    expect(await status(id)).toEqual(["needs_attention", "needs_attention"]);
    await agreeNow(h, guests[0]!);
    await lockAll(h, lead, id);
    await expect(h.claims.chooseNetwork(guests[0]!.person, guests[0]!.allocationId, "solana")).rejects.toMatchObject({ code: "LOCKED" });
    await expect(h.paydays.editAmounts(lead, id, { amounts: { [guests[0]!.allocationId]: "30", [guests[1]!.allocationId]: "20" } })).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("won’t build a payment the wallet can’t cover", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "900000" }]);
    await accept(h, guest!, baseWallet());
    const review = await lockAll(h, lead, guest!.paydayId);
    expect(review.problems[0]).toMatch(/enough test USDC/);
    await expect(h.payouts.preparePayment(lead, guest!.paydayId, guest!.allocationId)).rejects.toMatchObject({ code: "LOW_USDC" });

    const [second] = await makePayday(h, lead, [{ name: "Maya", amount: "5" }]);
    await accept(h, second!, baseWallet());
    await lockAll(h, lead, second!.paydayId);
    const eth = await h.stack.reader.getBalance({ address: leadAccount.address });
    await h.stack.test.setBalance({ address: leadAccount.address, value: 0n });
    await expect(h.payouts.preparePayment(lead, second!.paydayId, second!.allocationId)).rejects.toMatchObject({ code: "LOW_GAS" });
    await h.stack.test.setBalance({ address: leadAccount.address, value: eth });
  });

  it("asks Circle to open a USDC account only when the wallet has none", async () => {
    const wallet = solanaWallet();
    for (const createsAccount of [true, false]) {
      const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
      await accept(h, guest!, wallet);
      const review = await lockAll(h, lead, guest!.paydayId);
      expect(review.items[0]).toMatchObject({ ready: true, createsAccount });
      await approveIfNeeded(h, lead, guest!.paydayId);
      await pay(h, lead, guest!);
      await h.mine(6);
      await h.payouts.reconcilePayday(lead, guest!.paydayId, true);
      expect(await status(guest!.paydayId)).toEqual(["received"]);
    }
  });

  it("refuses a USDC account that isn’t really theirs or isn’t USDC", async () => {
    const wallet = solanaWallet();
    const account = await usdcAccountFor(parseSolanaAddress(wallet.address));
    h.stack.solanaBalances.set(account, { owner: wallet.address, amount: 0n, mint: "So11111111111111111111111111111111111111112" });
    const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "50" }]);
    await expect(accept(h, guest!, wallet)).rejects.toMatchObject({ code: "BAD_USDC_ACCOUNT" });
  });

  it("refuses the paying wallet as a destination", async () => {
    const [guest] = await makePayday(h, lead, [{ name: "Leo", amount: "50" }]);
    const own = { chain: "base" as const, address: leadAccount.address, sign: (message: string) => leadAccount.signMessage({ message }) };
    await expect(accept(h, guest!, own)).rejects.toMatchObject({ code: "SAME_WALLET" });
  });
});
