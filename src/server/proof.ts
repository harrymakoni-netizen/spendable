import "server-only";
import { env } from "@/config/env";
import type { TimelineEntry } from "@/domain/timeline";
import { db } from "./db";
import { timelinesFor } from "./timeline";

export type ProofPayment = { chain: "base" | "solana"; gross: string; net: string; receivedAt: string; timeline: TimelineEntry[] };
export type ProofOrder = { purpose: "card" | "topup"; creditCents: string; status: string; events: { at: string; text: string }[] };
export type Proof = { environment: "testnet" | "local_stack"; payments: ProofPayment[]; orders: ProofOrder[] };

const EVENT_TEXT: Record<string, string> = {
  "payment.completed": "Signed event from Vibed: payment completed", "payment.failed": "Signed event from Vibed: payment failed", "payment.expired": "Signed event from Vibed: payment expired",
  "payment.underpaid": "Signed event from Vibed: underpaid", "topup.completed": "Signed event from Vibed: top-up completed", "topup.failed": "Signed event from Vibed: top-up failed",
};

/**
 * Demonstration payments anyone may check. A payment appears only if it was a
 * staff test, and both the payer and the person paid are staff accounts that
 * agreed to be shown. Nobody from the pilot can appear here.
 */
export async function getProof(): Promise<Proof> {
  const environment = env().environment;
  const agreed = db()`select id from public.profiles where is_staff and public_proof_consent_at is not null`;
  const payments = await db()<{ id: string; chain: "base" | "solana"; gross_micro: string; received_net_micro: string; received_at: Date }[]>`
    select a.id, a.chain, a.gross_micro, a.received_net_micro, a.received_at
    from public.allocations a join public.distributions d on d.id = a.distribution_id
    where d.environment = ${environment} and d.is_test and a.received_at is not null
      and d.created_by in (${agreed}) and a.recipient_id in (${agreed})
    order by a.received_at desc limit 6`;
  const orders = await db()<{ id: string; purpose: "card" | "topup"; credit_cents: string; status: string; created_at: Date; pay_requested_at: Date | null; completed_at: Date | null; provider_payment_id: string | null }[]>`
    select id, purpose, credit_cents, status, created_at, pay_requested_at, completed_at, provider_payment_id
    from public.card_orders where environment = ${environment} and user_id in (${agreed}) and status = 'completed' order by created_at desc limit 4`;
  const hooks = await db()<{ payment_id: string; type: string; received_at: Date }[]>`
    select payment_id, type, received_at from public.webhook_events where payment_id = any(${orders.flatMap((o) => o.provider_payment_id ?? [])})`;
  const timelines = await timelinesFor(payments.map((p) => p.id));
  return {
    environment,
    payments: payments.map((p) => ({ chain: p.chain, gross: p.gross_micro, net: p.received_net_micro, receivedAt: p.received_at.toISOString(), timeline: timelines[p.id] ?? [] })),
    orders: orders.map((o) => ({
      purpose: o.purpose,
      creditCents: o.credit_cents,
      status: o.status,
      events: [
        { at: o.created_at.toISOString(), text: "Order created with Vibed" },
        ...(o.pay_requested_at ? [{ at: o.pay_requested_at.toISOString(), text: "Asked the sandbox to act as if it was paid" }] : []),
        ...hooks.filter((h) => h.payment_id === o.provider_payment_id).map((h) => ({ at: h.received_at.toISOString(), text: EVENT_TEXT[h.type] ?? "Signed event from Vibed" })),
        ...(o.completed_at ? [{ at: o.completed_at.toISOString(), text: "Card read back from Vibed with the new balance" }] : []),
      ].sort((a, b) => a.at.localeCompare(b.at)),
    })),
  };
}
