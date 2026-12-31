import "server-only";
import { env } from "@/config/env";
import { toSafeEvent, verifyVibedSignature } from "@/providers/vibed";
import { syncFromProvider } from "./cards";
import { db } from "./db";
import { log } from "./log";

const MAX_BYTES = 64 * 1024;

export type WebhookOutcome =
  | { status: 200; accepted: true; duplicate: boolean; eventId: string }
  | { status: 400 | 401 | 413 | 503; accepted: false };

/**
 * Checks the signature over the exact bytes, then stores identifiers only.
 * Returns success only after the event is saved, so Vibed can stop retrying.
 */
export async function acceptVibedWebhook(raw: Uint8Array, signature: string | null, testHeader: string | null = null): Promise<WebhookOutcome> {
  const secret = env().VIBED_WEBHOOK_SECRET;
  if (!secret) return { status: 503, accepted: false };
  if (raw.length > MAX_BYTES) return { status: 413, accepted: false };
  if (!verifyVibedSignature(raw, signature, secret)) return { status: 401, accepted: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return { status: 400, accepted: false };
  }
  const event = toSafeEvent(parsed);
  if (!event) return { status: 400, accepted: false };
  // Vibed marks sandbox events with livemode: false and x-vibed-test: 1. Anything live, or unmarked, isn’t ours to act on.
  const sandbox = event.sandbox ?? testHeader === "1";
  if (!sandbox && event.type !== "test.ping") {
    log("warn", "webhook_not_sandbox", { type: event.type });
    return { status: 400, accepted: false };
  }
  const inserted = await db()`
    insert into public.webhook_events (provider, event_id, type, payment_id, card_id, order_id, event_created_at)
    values ('vibed', ${event.id}, ${event.type}, ${event.paymentId}, ${event.cardId}, ${event.orderId}, ${event.createdAt})
    on conflict (provider, event_id) do nothing returning event_id`;
  return { status: 200, accepted: true, duplicate: inserted.length === 0, eventId: event.id };
}

/** Handles stored events. Order doesn’t matter because state is always re-read from Vibed. */
export async function processWebhooks(limit = 20): Promise<number> {
  const events = await db()<{ event_id: string; type: string; payment_id: string | null; card_id: string | null; order_id: string | null }[]>`
    update public.webhook_events set attempts = attempts + 1
    where (provider, event_id) in (
      select provider, event_id from public.webhook_events
      where processed_at is null and attempts < 8 order by received_at limit ${limit} for update skip locked)
    returning event_id, type, payment_id, card_id, order_id`;
  for (const event of events) {
    try {
      if (event.type !== "test.ping") await syncFromProvider({ paymentId: event.payment_id, cardId: event.card_id, orderId: event.order_id });
      await db()`update public.webhook_events set processed_at = now() where provider = 'vibed' and event_id = ${event.event_id}`;
    } catch (error) {
      log("warn", "webhook_retry_later", { type: event.type, error });
    }
  }
  return events.length;
}
