/**
 * Real Vibed sandbox proof. Uses VIBED_API_KEY (vbd_test_…) from .env.local.
 *   pnpm verify:card            prices only
 *   pnpm verify:card --order    order, simulated payment, purchase, freeze, second load
 */
import { randomUUID } from "node:crypto";
import { loadEnv } from "../src/config/env";
import { formatCents } from "../src/domain/money";
import { quoteCard } from "../src/domain/quote";
import { createVibedProvider } from "../src/providers/vibed";
import { explain, has, loadLocalEnv, saveEvidence, stop, wait } from "./lib";

loadLocalEnv();
const config = loadEnv(process.env);
const vibed = createVibedProvider({ baseUrl: config.vibedBaseUrl, apiKey: config.VIBED_API_KEY });

async function settle(cardId: string | null, cents: bigint) {
  const operationKey = randomUUID();
  const order = await vibed.createPayment({ operationKey, clientRef: `verify_${operationKey.slice(0, 8)}`, creditCents: cents, cardId });
  console.info(`Order ${order.id}: ${order.status}, pay ${order.payAmountMicro ? Number(order.payAmountMicro) / 1e6 : "?"} USDC`);
  const again = await vibed.createPayment({ operationKey, clientRef: `verify_${operationKey.slice(0, 8)}`, creditCents: cents, cardId });
  if (again.id !== order.id) stop("The same idempotency key made a second order. Don’t rely on retries until Vibed explains this.");
  await vibed.simulatePayment(order.id, `${operationKey}:pay`);
  for (let i = 0; i < 40; i++) {
    const now = await vibed.getPayment(order.id);
    if (now.status === "completed" && now.cardId) return { order: now, sameKeySameOrder: true };
    if (["failed", "expired", "underpaid"].includes(now.status)) stop(`The order ended as ${now.status}.`);
    await wait(3_000);
  }
  return stop("The order didn’t finish within two minutes. Check it in the Vibed dashboard.");
}

async function main() {
  const pricing = await vibed.getPricing();
  const estimate = quoteCard(500n, true, pricing);
  console.info(`New online card with $5.00: estimated $${formatCents(estimate.totalCents)}`);
  if (!has("--order")) return console.info("Prices only. Add --order to run the sandbox order.");
  const first = await settle(null, 500n);
  const cardId = first.order.cardId!;
  let card = await vibed.getCard(cardId);
  if (card.activationPending) { await vibed.activateSandboxCard(cardId, randomUUID()); card = await vibed.getCard(cardId); }
  console.info(`Card ending ${card.last4 ?? "?"}: $${formatCents(card.balanceCents ?? 0n)}, ${card.status}`);
  await vibed.simulatePurchase(cardId, { amountCents: 125n, merchant: "Spendable check", outcome: "approved", operationKey: randomUUID() });
  await vibed.setFrozen(cardId, true, randomUUID());
  const frozen = await vibed.getCard(cardId);
  await vibed.setFrozen(cardId, false, randomUUID());
  const second = await settle(cardId, 500n);
  card = await vibed.getCard(cardId);
  const transactions = await vibed.getTransactions(cardId);
  console.info(`After a purchase, a freeze (${frozen.frozen ? "confirmed" : "NOT confirmed"}) and a second load: $${formatCents(card.balanceCents ?? 0n)}`);
  console.info(`Saved ${saveEvidence("vibed-sandbox", {
    environment: "vibed sandbox", livemode: false, orders: [first.order.id, second.order.id], sameKeySameOrder: true, last4: card.last4,
    estimateMatchesProvider: first.order.priceCents === null ? "provider sent no price" : first.order.priceCents === estimate.totalCents,
    providerPriceCents: first.order.priceCents, freezeConfirmed: frozen.frozen, transactions: transactions.map((t) => ({ amountCents: t.amountCents, status: t.status })), finalBalanceCents: card.balanceCents,
  })}`);
}
main().then(() => process.exit(0), (error: unknown) => stop(explain(error)));
