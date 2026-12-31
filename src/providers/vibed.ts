import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { decimalToUnits } from "@/domain/money";
import type { CardPricing } from "@/domain/quote";
import { ProviderError } from "./errors";

/** Shop names we send to the sandbox, so its activity list shows which declines were ours. */
export const TEST_SHOP = "Spendable test shop";
export const REQUESTED_DECLINE = "Spendable requested decline";

const amount = z.union([z.number(), z.string()]);

const Pricing = z.object({
  online_card: z.object({
    card_issue_usd: amount,
    topup_fee_percent: amount,
    topup_fixed_fee_usd: amount,
    topup_min_usd: amount,
  }),
});

export const PAYMENT_STATUSES = ["waiting", "paid", "processing", "completed", "failed", "expired", "underpaid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const Payment = z.object({
  id: z.string().min(1),
  status: z.enum(PAYMENT_STATUSES),
  livemode: z.boolean().optional(),
  card_id: z.string().nullish(),
  amount_usd: amount.nullish(),
  price_usd: amount.nullish(),
  fee_usd: amount.nullish(),
  pay_amount: amount.nullish(),
  pay_currency: z.string().nullish(),
  pay_network: z.string().nullish(),
  received_usdc: amount.nullish(),
  client_ref: z.string().nullish(),
  expires_at: z.union([z.string(), z.number()]).nullish(),
});

// `number`, `cvv` and other reveal fields are never requested, and zod drops unknown keys.
const Card = z.object({
  id: z.string().min(1),
  status: z.string(),
  livemode: z.boolean().optional(),
  type: z.string().nullish(),
  last4: z.string().regex(/^\d{4}$/).nullish(),
  balance_usd: amount.nullish(),
  frozen: z.boolean().nullish(),
  activation_pending: z.boolean().nullish(),
  client_ref: z.string().nullish(),
});

const Transactions = z.object({
  livemode: z.boolean().optional(),
  data: z.array(
    z.object({
      id: z.union([z.string(), z.number()]).nullish(),
      description: z.string().nullish(),
      amount_usd: amount,
      status: z.string(),
      decline_reason: z.string().nullish(),
      date: z.string().nullish(),
    }),
  ),
});

const cents = (value: string | number | null | undefined) => (value == null ? null : decimalToUnits(value, 2));

/** Transaction amounts may be negative for purchases, so keep the size and drop the sign. */
const centsUnsigned = (value: string | number) => decimalToUnits(String(value).replace(/^-/, ""), 2);

export type VibedPayment = {
  id: string;
  status: PaymentStatus;
  cardId: string | null;
  amountCents: bigint | null;
  priceCents: bigint | null;
  feeCents: bigint | null;
  payAmountMicro: bigint | null;
  receivedMicro: bigint | null;
  expiresAt: string | null;
  clientRef: string | null;
};
export type VibedCard = {
  id: string;
  status: string;
  last4: string | null;
  balanceCents: bigint | null;
  frozen: boolean;
  activationPending: boolean;
};
export type VibedTransaction = {
  id: string;
  description: string;
  amountCents: bigint;
  status: string;
  declined: boolean;
  /** We asked the sandbox to decline this one, so it says nothing about how the card behaves. */
  declineRequested: boolean;
  declineReason: string | null;
  date: string | null;
};

export type VibedProvider = ReturnType<typeof createVibedProvider>;

export function createVibedProvider(options: { baseUrl: string; apiKey: string | undefined }) {
  async function call(method: "GET" | "POST", path: string, extra: { body?: unknown; key?: string; auth?: boolean } = {}) {
    const auth = extra.auth ?? true;
    if (auth) {
      if (!options.apiKey) throw new ProviderError("vibed", "NOT_CONFIGURED", "The Vibed sandbox key isn’t set up on this server.", false);
      if (!options.apiKey.startsWith("vbd_test_")) {
        throw new ProviderError("vibed", "LIVE_KEY_REFUSED", "Only a Vibed sandbox key can be used here.", false);
      }
    }
    let response: Response;
    try {
      response = await fetch(new URL(path, options.baseUrl), {
        method,
        headers: {
          accept: "application/json",
          ...(auth ? { authorization: `Bearer ${options.apiKey}` } : {}),
          ...(extra.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(extra.key ? { "idempotency-key": extra.key } : {}),
        },
        body: extra.body === undefined ? undefined : JSON.stringify(extra.body),
        signal: AbortSignal.timeout(20_000),
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new ProviderError("vibed", "UNREACHABLE", "Vibed didn’t answer. Check again in a moment. An order you’ve placed won’t be placed twice.", true);
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const nested = body as { code?: unknown; error?: { code?: unknown } | string } | null;
      const raw =
        typeof nested?.code === "string"
          ? nested.code
          : typeof nested?.error === "object" && typeof nested.error?.code === "string"
            ? nested.error.code
            : typeof nested?.error === "string"
              ? nested.error
              : "";
      const code = /^[A-Z_]{3,40}$/.test(raw) ? raw : `HTTP_${response.status}`;
      throw new ProviderError("vibed", code, describeError(code), response.status === 429 || response.status >= 500);
    }
    return body;
  }

  function sandboxOnly<T extends { livemode?: boolean }>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ProviderError("vibed", "BAD_RESPONSE", "Vibed sent a reply we couldn’t read.", true);
    if (parsed.data.livemode !== false) {
      throw new ProviderError("vibed", "NOT_SANDBOX", "Vibed’s reply wasn’t marked as sandbox, so it was refused.", false);
    }
    return parsed.data;
  }

  const toPayment = (raw: z.infer<typeof Payment>): VibedPayment => ({
    id: raw.id,
    status: raw.status,
    cardId: raw.card_id ?? null,
    amountCents: cents(raw.amount_usd),
    priceCents: cents(raw.price_usd),
    feeCents: cents(raw.fee_usd),
    payAmountMicro: raw.pay_amount == null ? null : decimalToUnits(raw.pay_amount, 6),
    receivedMicro: raw.received_usdc == null ? null : decimalToUnits(raw.received_usdc, 6),
    expiresAt: raw.expires_at == null ? null : new Date(raw.expires_at).toISOString(),
    clientRef: raw.client_ref ?? null,
  });

  const id = (value: string) => encodeURIComponent(value);

  return {
    async getPricing(): Promise<CardPricing> {
      const parsed = Pricing.safeParse(await call("GET", "/api/v1/pricing", { auth: false }));
      if (!parsed.success) throw new ProviderError("vibed", "BAD_RESPONSE", "Vibed’s prices couldn’t be read.", true);
      const online = parsed.data.online_card;
      return {
        issueCents: decimalToUnits(online.card_issue_usd, 2),
        loadFeeBps: decimalToUnits(online.topup_fee_percent, 2),
        loadFixedCents: decimalToUnits(online.topup_fixed_fee_usd, 2),
        minLoadCents: decimalToUnits(online.topup_min_usd, 2),
      };
    },

    /** The sandbox account’s pretend balance. Proves the key is accepted and is a test key. */
    async getSandboxBalance(): Promise<bigint> {
      const body = sandboxOnly(z.object({ livemode: z.boolean().optional(), balance_usd: amount }), await call("GET", "/api/v1/balance"));
      return decimalToUnits(body.balance_usd, 2);
    },

    /** New online card with its first load, or a load onto an existing card. */
    async createPayment(input: { operationKey: string; clientRef: string; creditCents: bigint; cardId: string | null }) {
      // The documented field is a JSON number. Whole cents under a million dollars survive that exactly.
      const amountUsd = Number(`${input.creditCents / 100n}.${(input.creditCents % 100n).toString().padStart(2, "0")}`);
      const body = input.cardId
        ? { type: "topup", card_id: input.cardId, amount_usd: amountUsd, client_ref: input.clientRef }
        : { type: "card", card_type: "online", amount_usd: amountUsd, client_ref: input.clientRef };
      return toPayment(sandboxOnly(Payment, await call("POST", "/api/v1/payments", { body, key: input.operationKey })));
    },

    async getPayment(paymentId: string) {
      return toPayment(sandboxOnly(Payment, await call("GET", `/api/v1/payments/${id(paymentId)}`)));
    },

    async simulatePayment(paymentId: string, operationKey: string) {
      await call("POST", `/api/v1/sandbox/payments/${id(paymentId)}/pay`, { body: {}, key: operationKey });
    },

    async getCard(cardId: string): Promise<VibedCard> {
      const raw = sandboxOnly(Card, await call("GET", `/api/v1/cards/${id(cardId)}`));
      return {
        id: raw.id,
        status: raw.status,
        last4: raw.last4 ?? null,
        balanceCents: cents(raw.balance_usd),
        frozen: raw.frozen ?? raw.status === "frozen",
        activationPending: raw.activation_pending ?? false,
      };
    },

    async getTransactions(cardId: string): Promise<VibedTransaction[]> {
      const parsed = Transactions.safeParse(await call("GET", `/api/v1/cards/${id(cardId)}/transactions`));
      if (!parsed.success) throw new ProviderError("vibed", "BAD_RESPONSE", "Vibed’s card activity couldn’t be read.", true);
      if (parsed.data.livemode === true) {
        throw new ProviderError("vibed", "NOT_SANDBOX", "Vibed’s reply wasn’t marked as sandbox, so it was refused.", false);
      }
      return parsed.data.data.map((entry, index) => ({
        id: String(entry.id ?? index),
        description: (entry.description ?? "Card purchase").slice(0, 80),
        amountCents: centsUnsigned(entry.amount_usd),
        status: entry.status,
        declined: /declin|fail|reject/i.test(entry.status) || Boolean(entry.decline_reason),
        declineRequested: entry.description === REQUESTED_DECLINE,
        declineReason: entry.decline_reason?.slice(0, 120) ?? null,
        date: entry.date ?? null,
      }));
    },

    async setFrozen(cardId: string, frozen: boolean, operationKey: string) {
      await call("POST", `/api/v1/cards/${id(cardId)}/${frozen ? "freeze" : "unfreeze"}`, { body: {}, key: operationKey });
    },

    async simulatePurchase(cardId: string, input: { amountCents: bigint; outcome: "approved" | "declined"; operationKey: string }) {
      const amountUsd = Number(`${input.amountCents / 100n}.${(input.amountCents % 100n).toString().padStart(2, "0")}`);
      await call("POST", `/api/v1/sandbox/cards/${id(cardId)}/transactions`, {
        body: { amount_usd: amountUsd, merchant: input.outcome === "declined" ? REQUESTED_DECLINE : TEST_SHOP, outcome: input.outcome },
        key: input.operationKey,
      });
    },

    async activateSandboxCard(cardId: string, operationKey: string) {
      await call("POST", `/api/v1/sandbox/cards/${id(cardId)}/activate`, { body: {}, key: operationKey });
    },
  };
}

function describeError(code: string): string {
  switch (code) {
    case "BAD_AMOUNT":
      return "Vibed didn’t accept that amount. Check the minimum and try again.";
    case "INSUFFICIENT_BALANCE":
      return "The shared sandbox balance is used up. Ask the person who runs this test to reset it.";
    case "ACCOUNT_PAUSED":
      return "The Vibed sandbox account is paused.";
    case "CARD_NOT_READY":
    case "CARD_NOT_ACTIVE":
      return "The card isn’t active yet. Check again in a minute.";
    case "CARD_RETIRED":
      return "This card has been closed.";
    case "CARD_NOT_FOUND":
    case "PAYMENT_NOT_FOUND":
    case "NOT_FOUND":
      return "Vibed can’t find that record. The sandbox may have been reset.";
    case "UNAUTHORIZED":
      return "Vibed didn’t accept the sandbox key on this server.";
    case "RATE_LIMITED":
      return "Vibed asked us to slow down. Nothing was charged. Try again in a few minutes.";
    default:
      return "Vibed couldn’t complete that. Check the order before trying again.";
  }
}

/* ---------- webhooks ---------- */

/** X-Vibed-Signature is the hex HMAC-SHA256 of the exact request bytes. */
export function verifyVibedSignature(rawBody: Uint8Array, header: string | null, secret: string): boolean {
  if (!header || !/^[0-9a-f]{64}$/i.test(header) || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(header, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const Envelope = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(80),
  created_at: z.union([z.string(), z.number()]).nullish(),
  livemode: z.boolean().nullish(),
  data: z
    .object({
      livemode: z.boolean().nullish(),
      card_id: z.string().max(200).nullish(),
      client_ref: z.string().max(200).nullish(),
      payment: z.object({ id: z.string().max(200).nullish(), card_id: z.string().max(200).nullish(), client_ref: z.string().max(200).nullish(), livemode: z.boolean().nullish() }).nullish(),
      payment_id: z.string().max(200).nullish(),
    })
    .nullish(),
});

export type SafeVibedEvent = { id: string; type: string; createdAt: string | null; paymentId: string | null; cardId: string | null; orderId: string | null; sandbox: boolean | null };

/** Keeps identifiers only. Codes, names, emails and merchant details are dropped here. */
export function toSafeEvent(json: unknown): SafeVibedEvent | null {
  const parsed = Envelope.safeParse(json);
  if (!parsed.success) return null;
  const { id, type, created_at, data } = parsed.data;
  const date = created_at == null ? null : new Date(created_at);
  const marks = [parsed.data.livemode, data?.livemode, data?.payment?.livemode].filter((m) => m != null);
  const ref = data?.payment?.client_ref ?? data?.client_ref ?? "";
  return {
    id,
    type,
    createdAt: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
    paymentId: data?.payment?.id ?? data?.payment_id ?? null,
    cardId: data?.card_id ?? data?.payment?.card_id ?? null,
    // Our own order number, which we attached when ordering. Covers an event that beats the order’s reply.
    orderId: /^order_[0-9a-f-]{36}$/.test(ref) ? ref.slice(6) : null,
    sandbox: marks.length === 0 ? null : marks.every((m) => m === false),
  };
}
