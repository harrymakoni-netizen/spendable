import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Person } from "@/server/session";
import { boot, WEBHOOK_SECRET, type Harness } from "../support/harness";

let h: Harness;
beforeAll(async () => { h = await boot(3); });
afterAll(() => h.stop());
beforeEach(() => h.stack.reset());

let n = 0;
const tester = () => h.person(`tester-${++n}@example.com`, { lead: true });
const order = async (p: Person) => (await h.cards.getCardPage(p)).orders[0]!;
const sentOrders = () => h.stack.vibedLog.filter((l) => l === "POST /api/v1/payments").length;
const press = (outcome: "approved" | "declined" = "approved") => ({ outcome, requestId: randomUUID() });
const body = (event: object) => new TextEncoder().encode(JSON.stringify({ livemode: false, ...event }));
const signed = (raw: Uint8Array) => createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");

describe("card orders", () => {
  it("new card, load, purchase, freeze, declined purchase, cheaper second load", async () => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "100" });
    expect(await order(maya)).toMatchObject({ status: "waiting", purpose: "card", estimatedTotalCents: "11395", priceCents: "11395", feeCents: "390" });
    expect((await h.cards.getCardPage(maya)).card).toBeNull(); // an order is not a card

    await h.cards.paySandboxOrder(maya, id);
    let page = await h.cards.getCardPage(maya);
    expect(page.orders[0]!.status).toBe("completed");
    expect(page.card).toMatchObject({ last4: "4242", balanceCents: "10000", frozen: false });

    await h.cards.testPurchase(maya, page.card!.id, press());
    page = await h.cards.getCardPage(maya);
    expect(page.card!.balanceCents).toBe("8750");
    await h.cards.setCardFrozen(maya, page.card!.id, true);
    await h.cards.testPurchase(maya, page.card!.id, press());
    page = await h.cards.getCardPage(maya);
    expect(page.card).toMatchObject({ balanceCents: "8750", frozen: true });
    expect(page.transactions![0]).toMatchObject({ declined: true, declineRequested: false, declineReason: "Card is frozen" });
    await h.cards.setCardFrozen(maya, page.card!.id, false);

    const second = await h.cards.createOrder(maya, { amount: "100" });
    expect(await order(maya)).toMatchObject({ purpose: "topup", priceCents: "10390" }); // no $10.05 this time
    await h.cards.paySandboxOrder(maya, second.id);
    expect((await h.cards.getCardPage(maya)).card!.balanceCents).toBe("18750");
  });

  it("allows one open order, even from two tabs", async () => {
    const maya = await tester();
    const before = sentOrders();
    const results = await Promise.allSettled([1, 2, 3].map(() => h.cards.createOrder(maya, { amount: "20" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sentOrders()).toBe(before + 1);
    await expect(h.cards.createOrder(maya, { amount: "20" })).rejects.toMatchObject({ code: "ORDER_OPEN" });
  });

  it("recovers an order whose reply was lost, without ordering twice", async () => {
    const maya = await tester();
    h.stack.controls.vibedDropCreateReply = true;
    const count = h.stack.payments.size;
    await expect(h.cards.createOrder(maya, { amount: "20" })).rejects.toMatchObject({ code: "UNREACHABLE" });
    expect(await order(maya)).toMatchObject({ status: "creating" });
    h.stack.controls.vibedDropCreateReply = false;
    await h.cards.refreshOrder(maya, (await order(maya)).id);
    expect(await order(maya)).toMatchObject({ status: "waiting" });
    expect(h.stack.payments.size).toBe(count + 1);
  });

  it.each(["paid", "processing", "underpaid", "failed", "expired"] as const)("%s is never shown as a loaded card", async (stuck) => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "20" });
    h.stack.controls.vibedStickAt = stuck;
    await h.cards.paySandboxOrder(maya, id);
    const page = await h.cards.getCardPage(maya);
    expect(page.orders[0]!.status).toBe(stuck);
    expect(page.card).toBeNull();
    const again = h.cards.createOrder(maya, { amount: "20" });
    if (stuck === "paid" || stuck === "processing") await expect(again).rejects.toMatchObject({ code: "ORDER_OPEN" });
    else await expect(again).resolves.toBeTruthy();
    await expect(h.cards.paySandboxOrder(maya, id)).rejects.toMatchObject({ code: "NOT_WAITING" });
  });

  it("checks minimum, precision, test ceiling and access", async () => {
    const maya = await tester();
    await expect(h.cards.createOrder(maya, { amount: "4.99" })).rejects.toMatchObject({ code: "BELOW_MINIMUM" });
    await expect(h.cards.createOrder(maya, { amount: "5.001" })).rejects.toMatchObject({ code: "TOO_PRECISE" });
    await expect(h.cards.createOrder(maya, { amount: "-5" })).rejects.toMatchObject({ code: "NEGATIVE" });
    await expect(h.cards.createOrder(maya, { amount: "501" })).rejects.toMatchObject({ code: "OVER_TEST_LIMIT" });
    const outsider = await h.person("outsider@example.com");
    await expect(h.cards.getCardPage(outsider)).rejects.toMatchObject({ code: "NO_CARD_YET" });
  });

  it("tells a decline it asked for apart from one Vibed decided on, and ignores a repeated press", async () => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "100" });
    // Three quick presses on “Simulate paying this order” make one load.
    await Promise.allSettled([1, 2, 3].map(() => h.cards.paySandboxOrder(maya, id)));
    await h.cards.refreshOrder(maya, id);
    let page = await h.cards.getCardPage(maya);
    expect(page.card!.balanceCents).toBe("10000");
    const once = press();
    const twice = await Promise.allSettled([h.cards.testPurchase(maya, page.card!.id, once), h.cards.testPurchase(maya, page.card!.id, once)]);
    expect(twice.every((r) => r.status === "fulfilled")).toBe(true);
    page = await h.cards.getCardPage(maya);
    expect([page.card!.balanceCents, page.transactions!.length]).toEqual(["8750", 1]);
    expect(await h.cards.testPurchase(maya, page.card!.id, press("declined"))).toEqual({ decision: "declined", requestedDecline: true, reason: "Declined in sandbox" });
    await h.cards.setCardFrozen(maya, page.card!.id, true);
    expect(await h.cards.testPurchase(maya, page.card!.id, press())).toEqual({ decision: "declined", requestedDecline: false, reason: "Card is frozen" });
    page = await h.cards.getCardPage(maya);
    expect(page.card!.balanceCents).toBe("8750");
    expect(page.transactions!.map((t) => t.declineRequested)).toEqual([false, true, false]);
  });

  it("stops ordering after two refusals, before Vibed pauses everyone", async () => {
    const maya = await tester();
    h.stack.controls.vibedRefuse = true;
    for (let i = 0; i < 2; i++) await expect(h.cards.createOrder(maya, { amount: "20" })).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    const before = sentOrders();
    h.stack.controls.vibedRefuse = false;
    await expect(h.cards.createOrder(await tester(), { amount: "20" })).rejects.toMatchObject({ code: "CARDS_RESTING" });
    expect(sentOrders()).toBe(before);
    await h.sql`update public.card_orders set created_at = created_at - interval '11 minutes' where status = 'failed'`;
    await expect(h.cards.createOrder(maya, { amount: "20" })).resolves.toBeTruthy();
  });

  it("refuses an answer about somebody else’s order", async () => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "20" });
    const payment = [...h.stack.payments.values()].at(-1)!;
    payment.client_ref = `order_${randomUUID()}`;
    await expect(h.cards.paySandboxOrder(maya, id)).rejects.toMatchObject({ code: "OTHER_ORDER" });
    expect((await h.cards.getCardPage(maya)).card).toBeNull();
    payment.client_ref = `order_${id}`;
    await h.cards.refreshOrder(maya, id);
    expect((await order(maya)).status).toBe("completed");
  });

  it("nobody can touch someone else’s order or card", async () => {
    const [maya, eve] = [await tester(), await tester()];
    const { id } = await h.cards.createOrder(maya, { amount: "20" });
    await expect(h.cards.paySandboxOrder(eve, id)).rejects.toMatchObject({ status: 404 });
    await h.cards.paySandboxOrder(maya, id);
    const card = (await h.cards.getCardPage(maya)).card!;
    await expect(h.cards.setCardFrozen(eve, card.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(h.cards.testPurchase(eve, card.id, press())).rejects.toMatchObject({ status: 404 });
  });
});

describe("webhooks", () => {
  it("rejects bad signatures before reading anything", async () => {
    const raw = body({ id: "evt_bad", type: "payment.completed" });
    expect((await h.webhooks.acceptVibedWebhook(raw, "0".repeat(64))).status).toBe(401);
    expect((await h.webhooks.acceptVibedWebhook(raw, null)).status).toBe(401);
    expect((await h.webhooks.acceptVibedWebhook(new TextEncoder().encode("not json"), signed(new TextEncoder().encode("not json")))).status).toBe(400);
    expect((await h.webhooks.acceptVibedWebhook(new Uint8Array(70_000), "0".repeat(64))).status).toBe(413);
    expect(await h.sql`select 1 from public.webhook_events where event_id = 'evt_bad'`).toHaveLength(0);
  });

  it("accepts a ping, and the same event only once", async () => {
    const raw = body({ id: `evt_${randomUUID()}`, type: "test.ping", created_at: new Date().toISOString() });
    expect(await h.webhooks.acceptVibedWebhook(raw, signed(raw))).toMatchObject({ status: 200, duplicate: false });
    expect(await h.webhooks.acceptVibedWebhook(raw, signed(raw))).toMatchObject({ status: 200, duplicate: true });
    await h.webhooks.processWebhooks();
    expect(await h.sql`select 1 from public.webhook_events where processed_at is null`).toHaveLength(0);
  });

  it("refuses signed events that are live or carry no sandbox mark", async () => {
    const paid = { type: "payment.completed", data: { payment: { id: "pay_live" } } };
    for (const [event, header, status] of [
      [{ id: "evt_live", livemode: true, ...paid }, "1", 400], [{ id: "evt_nested", livemode: undefined, type: "payment.completed", data: { payment: { id: "p", livemode: true } } }, "1", 400],
      [{ id: "evt_unmarked", livemode: undefined, ...paid }, null, 400], [{ id: `evt_${randomUUID()}`, livemode: undefined, ...paid }, "1", 200],
    ] as const) {
      const raw = body(event);
      expect((await h.webhooks.acceptVibedWebhook(raw, signed(raw), header)).status, event.id).toBe(status);
    }
    expect(await h.sql`select 1 from public.webhook_events where event_id in ('evt_live', 'evt_nested', 'evt_unmarked')`).toHaveLength(0);
  });

  it("matches an event that arrives before the order’s own reply", async () => {
    const maya = await tester();
    h.stack.controls.vibedDropCreateReply = true;
    await expect(h.cards.createOrder(maya, { amount: "20" })).rejects.toMatchObject({ code: "UNREACHABLE" });
    h.stack.controls.vibedDropCreateReply = false;
    const waiting = await order(maya);
    const payment = [...h.stack.payments.values()].at(-1)!;
    const raw = body({ id: `evt_${randomUUID()}`, type: "payment.completed", data: { payment: { id: payment.id, client_ref: `order_${waiting.id}` } } });
    await h.webhooks.acceptVibedWebhook(raw, signed(raw));
    await h.webhooks.processWebhooks();
    expect(await order(maya)).toMatchObject({ id: waiting.id, status: "waiting" }); // found, and still only what Vibed says it is
  });

  it("trusts Vibed’s current state, not the event, when events arrive out of order", async () => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "20" });
    const [{ provider_payment_id: paymentId }] = (await h.sql`select provider_payment_id from public.card_orders where id = ${id}`) as unknown as [{ provider_payment_id: string }];
    const deliver = async (type: string) => {
      const raw = body({ id: `evt_${randomUUID()}`, type, data: { payment: { id: paymentId } } });
      await h.webhooks.acceptVibedWebhook(raw, signed(raw));
      await h.webhooks.processWebhooks();
    };
    await deliver("payment.completed"); // claims done, provider says waiting
    expect((await order(maya)).status).toBe("waiting");
    await h.cards.paySandboxOrder(maya, id);
    await deliver("payment.expired"); // late and wrong
    const page = await h.cards.getCardPage(maya);
    expect(page.orders[0]!.status).toBe("completed");
    expect(page.card!.balanceCents).toBe("2000"); // loaded once
  });

  it("keeps an event for later when Vibed is down", async () => {
    const maya = await tester();
    const { id } = await h.cards.createOrder(maya, { amount: "20" });
    const [row] = await h.sql`select provider_payment_id from public.card_orders where id = ${id}`;
    const raw = body({ id: `evt_${randomUUID()}`, type: "payment.completed", data: { payment: { id: row!.provider_payment_id } } });
    await h.webhooks.acceptVibedWebhook(raw, signed(raw));
    h.stack.controls.vibedDown = true;
    await h.webhooks.processWebhooks();
    expect(await h.sql`select 1 from public.webhook_events where processed_at is null`).toHaveLength(1);
    h.stack.controls.vibedDown = false;
    await h.webhooks.processWebhooks();
    expect(await h.sql`select 1 from public.webhook_events where processed_at is null`).toHaveLength(0);
  });

  it("stores and logs no codes, emails or card numbers", async () => {
    const spies = (["info", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const secret = { code: "918273", email: "private@example.com", number: "4242424242424242", merchant: "Secret shop" };
    const raw = body({ id: `evt_${randomUUID()}`, type: "card.otp", data: { card_id: "card_x", ...secret } });
    await h.webhooks.acceptVibedWebhook(raw, signed(raw));
    await h.webhooks.processWebhooks();
    const stored = JSON.stringify(await h.sql`select * from public.webhook_events`);
    const logged = JSON.stringify(spies.map((s) => s.mock.calls));
    for (const value of Object.values(secret)) {
      expect(stored).not.toContain(value);
      expect(logged).not.toContain(value);
    }
    spies.forEach((s) => s.mockRestore());
  });
});
