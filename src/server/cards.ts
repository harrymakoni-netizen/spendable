import "server-only";
import { z } from "zod";
import { env } from "@/config/env";
import { centsToMicro, parseCents, sum } from "@/domain/money";
import { quoteCard } from "@/domain/quote";
import { ProviderError } from "@/providers/errors";
import type { PaymentStatus } from "@/providers/vibed";
import { asUser, db, isUniqueViolation, transaction } from "./db";
import { AppError, notFound } from "./errors";
import { rateLimit } from "./http";
import { log } from "./log";
import { providers } from "./providers";
import type { Person } from "./session";

/**
 * Vibed sandbox cards. Nothing here touches the testnet USDC a person received:
 * the payment on chain and the sandbox card payment are two separate proofs.
 */

type OrderStatus = PaymentStatus | "creating";
type OrderRow = {
  id: string; operation_key: string; user_id: string; allocation_id: string | null; card_id: string | null; purpose: "card" | "topup";
  credit_cents: string; estimated_total_cents: string; price_cents: string | null; fee_cents: string | null; pay_amount_micro: string | null;
  received_micro: string | null; provider_payment_id: string | null; status: OrderStatus; expires_at: Date | null; last_error: string | null; created_at: Date;
};
type CardRow = {
  id: string; provider_card_id: string; last4: string | null; status: string; frozen: boolean; activation_pending: boolean; balance_cents: string | null; synced_at: Date;
};

const OPEN: OrderStatus[] = ["creating", "waiting", "paid", "processing"];

/** The card page is for approved testers and for people whose Solana payment has been verified. */
async function requireCardAccess(person: Person): Promise<{ allocationId: string | null; budget: bigint | null }> {
  const [row] = await asUser(person.id, (tx) => tx<{ id: string; received_net_micro: string }[]>`
    select id, received_net_micro from public.allocations
    where recipient_id = ${person.id} and received_at is not null and chain = 'solana' order by received_at desc limit 1`);
  if (row) return { allocationId: row.id, budget: BigInt(row.received_net_micro) };
  if (person.canLead) return { allocationId: null, budget: null };
  throw new AppError(403, "NO_CARD_YET", "A card needs USDC on Solana. This opens once a Solana payment to you has been verified.");
}

export async function getCardPage(person: Person) {
  const access = await requireCardAccess(person);
  const { cards, orders } = await asUser(person.id, async (tx) => ({
    cards: await tx<CardRow[]>`select * from public.card_references where user_id = ${person.id} and environment = ${env().environment} order by created_at desc limit 1`,
    orders: await tx<OrderRow[]>`select * from public.card_orders where user_id = ${person.id} and environment = ${env().environment} order by created_at desc limit 10`,
  }));
  const card = cards[0];
  const [pricing, transactions] = await Promise.all([
    providers().vibed.getPricing().catch(() => null),
    card ? providers().vibed.getTransactions(card.provider_card_id).catch(() => null) : Promise.resolve([]),
  ]);
  return {
    environment: env().environment,
    receivedUsdc: access.budget,
    configured: Boolean(env().VIBED_API_KEY),
    pricing,
    card: card
      ? {
          id: card.id, last4: card.last4, status: card.status, frozen: card.frozen, activationPending: card.activation_pending,
          balanceCents: card.balance_cents, syncedAt: card.synced_at.toISOString(),
        }
      : null,
    transactions,
    orders: orders.map((o) => ({
      id: o.id, purpose: o.purpose, status: o.status, creditCents: o.credit_cents, estimatedTotalCents: o.estimated_total_cents,
      priceCents: o.price_cents, feeCents: o.fee_cents, payAmountMicro: o.pay_amount_micro, receivedMicro: o.received_micro,
      expiresAt: o.expires_at?.toISOString() ?? null, lastError: o.last_error, createdAt: o.created_at.toISOString(),
    })),
  };
}

export const NewOrder = z.object({ amount: z.string().max(12) }).strict();

export async function createOrder(person: Person, input: z.infer<typeof NewOrder>): Promise<{ id: string }> {
  const access = await requireCardAccess(person);
  if (!env().VIBED_API_KEY) throw new AppError(503, "CARDS_OFF", "Test cards aren’t connected on this site yet. Your payment isn’t affected.");
  const credit = parseCents(input.amount);
  await rateLimit(`card-order:${person.id}`, 6, 3_600);
  await rateLimit("card-order:all", 40, 600);

  const pricing = await providers().vibed.getPricing();
  if (credit < pricing.minLoadCents) {
    throw new AppError(422, "BELOW_MINIMUM", `The smallest load for this card is $${pricing.minLoadCents / 100n}.${(pricing.minLoadCents % 100n).toString().padStart(2, "0")}.`);
  }
  await protectSandbox(person);
  if (credit > 50_000n) throw new AppError(422, "OVER_TEST_LIMIT", "Test loads are limited to $500 so the shared sandbox balance lasts.");

  let order: OrderRow;
  try {
    order = await transaction(async (tx) => {
      const [card] = await tx<{ id: string }[]>`
        select id from public.card_references where user_id = ${person.id} and environment = ${env().environment} order by created_at desc limit 1`;
      const quote = quoteCard(credit, !card, pricing);
      if (access.budget !== null) {
        const spent = await tx<{ estimated_total_cents: string }[]>`
          select estimated_total_cents from public.card_orders where user_id = ${person.id} and allocation_id = ${access.allocationId}
            and status not in ('failed', 'expired')`;
        const left = access.budget - centsToMicro(sum(spent.map((s) => BigInt(s.estimated_total_cents))));
        if (centsToMicro(quote.totalCents) > left) {
          throw new AppError(422, "UNAFFORDABLE", "That comes to more than the payment you received, once fees are added. Your payment isn’t affected.");
        }
      }
      const [row] = await tx<OrderRow[]>`
        insert into public.card_orders (user_id, allocation_id, card_id, purpose, credit_cents, estimated_total_cents, environment, is_test)
        values (${person.id}, ${access.allocationId}, ${card?.id ?? null}, ${card ? "topup" : "card"}, ${credit.toString()},
          ${quote.totalCents.toString()}, ${env().environment}, ${person.isStaff}) returning *`;
      return row!;
    });
  } catch (error) {
    if (isUniqueViolation(error, "one_open_card_order")) {
      throw new AppError(409, "ORDER_OPEN", "You already have a card payment in progress. Finish or check that one first.");
    }
    throw error;
  }
  await syncOrder(order.id);
  return { id: order.id };
}

/**
 * Vibed pauses a card type after three refused orders in ten minutes, and issues
 * about 100 new cards a day across everyone. Stop well before either.
 */
async function protectSandbox(person: Person): Promise<void> {
  const [row] = await db()<{ refused: number; new_cards: number; mine: number }[]>`
    select
      (count(*) filter (where status = 'failed' and provider_payment_id is null and created_at > now() - interval '10 minutes'))::int as refused,
      (count(*) filter (where purpose = 'card'))::int as new_cards,
      (count(*) filter (where user_id = ${person.id}))::int as mine
    from public.card_orders where created_at > now() - interval '24 hours' and environment = ${env().environment}`;
  if (row!.refused >= 2) throw new AppError(503, "CARDS_RESTING", "Vibed refused the last few test orders, so we’re pausing for ten minutes. Nothing was charged.");
  if (row!.new_cards >= 40) throw new AppError(503, "CARDS_FULL", "The pilot has used its test cards for today. Your payment isn’t affected.");
  if (row!.mine >= 12) throw new AppError(429, "SLOW_DOWN", "That’s enough test loads for one day.");
}

async function loadOrder(id: string): Promise<OrderRow | undefined> {
  const [row] = await db()<OrderRow[]>`select * from public.card_orders where id = ${id}`;
  return row;
}

/**
 * Brings one order in line with what Vibed says. If the create call’s answer
 * was lost, the same idempotency key is sent again, which Vibed documents as
 * returning the original payment.
 */
export async function syncOrder(orderId: string): Promise<void> {
  const order = await loadOrder(orderId);
  if (!order || order.status === "completed") return;
  const { vibed } = providers();
  try {
    let payment;
    if (order.provider_payment_id) {
      payment = await vibed.getPayment(order.provider_payment_id);
    } else {
      if (order.status !== "creating") return;
      const [card] = order.card_id
        ? await db()<{ provider_card_id: string }[]>`select provider_card_id from public.card_references where id = ${order.card_id}`
        : [];
      payment = await vibed.createPayment({
        operationKey: order.operation_key,
        clientRef: `order_${order.id}`,
        creditCents: BigInt(order.credit_cents),
        cardId: card?.provider_card_id ?? null,
      });
    }
    if (payment.clientRef && payment.clientRef !== `order_${order.id}`) {
      throw new ProviderError("vibed", "OTHER_ORDER", "Vibed answered about a different order, so nothing was changed.", true);
    }
    let cardRef = order.card_id;
    if (payment.status === "completed") {
      if (!payment.cardId) throw new ProviderError("vibed", "NO_CARD", "Vibed finished the payment but hasn’t linked the card yet.", true);
      cardRef = await syncCard(order.user_id, payment.cardId);
    }
    await db()`
      update public.card_orders set provider_payment_id = ${payment.id}, status = ${payment.status},
        completed_at = case when ${payment.status === "completed"} then coalesce(completed_at, now()) end, card_id = ${cardRef},
        price_cents = ${payment.priceCents?.toString() ?? order.price_cents}, fee_cents = ${payment.feeCents?.toString() ?? order.fee_cents},
        pay_amount_micro = ${payment.payAmountMicro?.toString() ?? order.pay_amount_micro},
        received_micro = ${payment.receivedMicro?.toString() ?? order.received_micro},
        expires_at = ${payment.expiresAt ?? order.expires_at}, last_error = null, updated_at = now()
      where id = ${orderId} and status <> 'completed'`;
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    log("warn", "card_order_sync", { orderId, code: error.code });
    // Only a definite refusal of a brand-new order closes it. Anything unclear stays open and is checked again.
    const refused = !order.provider_payment_id && !error.retryable && error.code !== "NOT_CONFIGURED" && error.code !== "NOT_SANDBOX";
    await db()`
      update public.card_orders set last_error = ${error.message.slice(0, 200)}, status = ${refused ? "failed" : order.status}, updated_at = now()
      where id = ${orderId} and status <> 'completed'`;
    throw error;
  }
}

/** Reads the card back from Vibed. Stores the last four digits and balance, never the full number. */
async function syncCard(userId: string, providerCardId: string): Promise<string> {
  const card = await providers().vibed.getCard(providerCardId);
  const [row] = await db()<{ id: string; user_id: string }[]>`
    insert into public.card_references (user_id, provider_card_id, last4, status, frozen, activation_pending, balance_cents, environment)
    values (${userId}, ${providerCardId}, ${card.last4}, ${card.status}, ${card.frozen}, ${card.activationPending}, ${card.balanceCents?.toString() ?? null}, ${env().environment})
    on conflict (provider_card_id) do update set last4 = coalesce(excluded.last4, public.card_references.last4), status = excluded.status,
      frozen = excluded.frozen, activation_pending = excluded.activation_pending, balance_cents = excluded.balance_cents, synced_at = now()
      where public.card_references.user_id = excluded.user_id
    returning id, user_id`;
  if (!row) throw new AppError(409, "CARD_OWNER", "That card belongs to someone else.");
  return row.id;
}

async function ownOrder(person: Person, orderId: string): Promise<OrderRow> {
  const [row] = await asUser(person.id, (tx) => tx<OrderRow[]>`select * from public.card_orders where id = ${orderId}`);
  if (!row) throw notFound();
  return row;
}
async function ownCard(person: Person, cardId: string): Promise<CardRow> {
  const [row] = await asUser(person.id, (tx) => tx<CardRow[]>`select * from public.card_references where id = ${cardId}`);
  if (!row) throw notFound();
  return row;
}

export async function refreshOrder(person: Person, orderId: string): Promise<void> {
  await ownOrder(person, orderId);
  await syncOrder(orderId);
}

/** Sandbox only: asks Vibed to act as if the exact amount had been paid. Sends nothing. */
export async function paySandboxOrder(person: Person, orderId: string): Promise<void> {
  const order = await ownOrder(person, orderId);
  if (order.status !== "waiting" || !order.provider_payment_id) {
    throw new AppError(409, "NOT_WAITING", "This order isn’t waiting for a payment. Check its status.");
  }
  await db()`update public.card_orders set pay_requested_at = coalesce(pay_requested_at, now()) where id = ${orderId}`;
  await providers().vibed.simulatePayment(order.provider_payment_id, `${order.operation_key}:pay`);
  await syncOrder(orderId);
}

export async function refreshCard(person: Person, cardId: string): Promise<void> {
  const card = await ownCard(person, cardId);
  await syncCard(person.id, card.provider_card_id);
}

export async function setCardFrozen(person: Person, cardId: string, frozen: boolean): Promise<void> {
  const card = await ownCard(person, cardId);
  await providers().vibed.setFrozen(card.provider_card_id, frozen, crypto.randomUUID());
  await syncCard(person.id, card.provider_card_id);
}

export const TestPurchase = z.object({ outcome: z.enum(["approved", "declined"]), requestId: z.uuid() }).strict();

export type PurchaseResult = { decision: "approved" | "declined" | "not_listed"; requestedDecline: boolean; reason: string | null };

/**
 * A pretend purchase. The answer comes from Vibed’s own activity list, not from
 * what we asked for, so a frozen card only counts as blocked if Vibed blocked it.
 */
export async function testPurchase(person: Person, cardId: string, input: z.infer<typeof TestPurchase>): Promise<PurchaseResult> {
  const card = await ownCard(person, cardId);
  await rateLimit(`card-test:${person.id}`, 20, 3_600);
  const { vibed } = providers();
  const seen = new Set((await vibed.getTransactions(card.provider_card_id)).map((t) => t.id));
  // The browser’s own number for this press. A double click or a retry can’t become two purchases.
  await vibed.simulatePurchase(card.provider_card_id, { amountCents: 1_250n, outcome: input.outcome, operationKey: `${card.id}:${input.requestId}` });
  const fresh = (await vibed.getTransactions(card.provider_card_id)).find((t) => !seen.has(t.id));
  await syncCard(person.id, card.provider_card_id);
  return { decision: !fresh ? "not_listed" : fresh.declined ? "declined" : "approved", requestedDecline: input.outcome === "declined", reason: fresh?.declineReason ?? null };
}

export async function activateCard(person: Person, cardId: string): Promise<void> {
  const card = await ownCard(person, cardId);
  const current = await providers().vibed.getCard(card.provider_card_id);
  if (current.activationPending) await providers().vibed.activateSandboxCard(card.provider_card_id, `${card.id}:activate`);
  await syncCard(person.id, card.provider_card_id);
}

/** Orders and cards named by a webhook, always re-read from Vibed rather than trusted from the event. */
export async function syncFromProvider(ids: { paymentId: string | null; cardId: string | null; orderId?: string | null }): Promise<void> {
  if (ids.paymentId || ids.orderId) {
    const [order] = await db()<{ id: string }[]>`
      select id from public.card_orders where provider_payment_id = ${ids.paymentId}
        or (id = ${ids.orderId ?? null} and (provider_payment_id is null or provider_payment_id = ${ids.paymentId}))`;
    if (order) await syncOrder(order.id);
  }
  if (ids.cardId) {
    const [card] = await db()<{ user_id: string }[]>`select user_id from public.card_references where provider_card_id = ${ids.cardId}`;
    if (card) await syncCard(card.user_id, ids.cardId);
  }
}

export async function syncOpenOrders(limit = 10): Promise<number> {
  const rows = await db()<{ id: string }[]>`
    select id from public.card_orders where status = any(${OPEN}::public.card_order_status[]) and environment = ${env().environment}
      and updated_at < now() - interval '20 seconds' order by updated_at limit ${limit}`;
  for (const { id } of rows) await syncOrder(id).catch(() => undefined);
  return rows.length;
}
