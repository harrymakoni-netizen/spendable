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

const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-3)}`;

async function purchase(cardId: string, outcome: "approved" | "declined") {
  const seen = new Set((await vibed.getTransactions(cardId)).map((t) => t.id));
  await vibed.simulatePurchase(cardId, { amountCents: 125n, outcome, operationKey: randomUUID() });
  const fresh = (await vibed.getTransactions(cardId)).find((t) => !seen.has(t.id));
  return { asked: outcome, answer: !fresh ? "not listed" : fresh.declined ? "declined" : "approved", reason: fresh?.declineReason ?? null, balanceCents: (await vibed.getCard(cardId)).balanceCents };
}

async function main() {
  const pricing = await vibed.getPricing();
  const estimate = quoteCard(500n, true, pricing);
  console.info(`New online card with $5.00: estimated $${formatCents(estimate.totalCents)}`);
  if (!has("--order")) return console.info("Prices only. Add --order to run the sandbox order.");
  console.info(`Sandbox balance $${formatCents(await vibed.getSandboxBalance())}`);
  const first = await settle(null, 500n);
  const cardId = first.order.cardId!;
  let card = await vibed.getCard(cardId);
  if (card.activationPending) { await vibed.activateSandboxCard(cardId, randomUUID()); card = await vibed.getCard(cardId); }
  console.info(`Card ending ${card.last4 ?? "?"}: $${formatCents(card.balanceCents ?? 0n)}, ${card.status}`);
  const bought = await purchase(cardId, "approved");
  const requestedDecline = await purchase(cardId, "declined");
  await vibed.setFrozen(cardId, true, randomUUID());
  const frozen = (await vibed.getCard(cardId)).frozen;
  // The docs don’t say what the sandbox does here, so record whatever it answers.
  const whileFrozen = await purchase(cardId, "approved");
  await vibed.setFrozen(cardId, false, randomUUID());
  const second = await settle(cardId, 500n);
  card = await vibed.getCard(cardId);
  console.info(`Bought: ${bought.answer}. Asked for a decline: ${requestedDecline.answer}. Bought while frozen: ${whileFrozen.answer}. Second load done, balance $${formatCents(card.balanceCents ?? 0n)}`);
  if (whileFrozen.answer !== "declined") console.info("Note: the sandbox didn’t block a purchase on a frozen card. Don’t claim that it does.");
  // Shortened references only. No full card, order or key ever goes in this file.
  console.info(`Saved ${saveEvidence("vibed-sandbox", {
    label: config.environment === "testnet" ? "verified Vibed sandbox" : "local simulation", livemode: false, at: new Date().toISOString(), orders: [short(first.order.id), short(second.order.id)], card: `ends ${card.last4 ?? "?"}`,
    sameKeySameOrder: true, estimatedCents: estimate.totalCents, providerPriceCents: first.order.priceCents, estimateMatchesProvider: first.order.priceCents === null ? "provider sent no price" : first.order.priceCents === estimate.totalCents,
    secondLoadSkippedCardPrice: second.order.priceCents === null ? "provider sent no price" : second.order.priceCents === quoteCard(500n, false, pricing).totalCents,
    purchase: bought, requestedDecline, freezeConfirmed: frozen, purchaseWhileFrozen: whileFrozen, finalBalanceCents: card.balanceCents,
  })}`);
}
main().then(() => process.exit(0), (error: unknown) => stop(explain(error)));
