/**
 * Checks the webhook address with events we sign ourselves, using VIBED_WEBHOOK_SECRET.
 * This is a local signed fixture. It proves the address and secret work, not that Vibed has called it.
 *
 *   pnpm verify:webhook                         uses APP_ORIGIN
 *   pnpm verify:webhook --url https://…/api/webhooks/vibed
 */
import { createHmac, randomUUID } from "node:crypto";
import { loadLocalEnv, option, saveEvidence, stop } from "./lib";

loadLocalEnv();
const secret = process.env.VIBED_WEBHOOK_SECRET ?? stop("Set VIBED_WEBHOOK_SECRET in .env.local first.");
const url = option("--url") ?? new URL("/api/webhooks/vibed", process.env.APP_ORIGIN ?? "http://localhost:3000").href;
const id = `evt_spendable_check_${randomUUID()}`;
const body = JSON.stringify({ id, type: "test.ping", livemode: false, created_at: new Date().toISOString(), data: {} });
const live = JSON.stringify({ id: `${id}_live`, type: "payment.completed", livemode: true, created_at: new Date().toISOString(), data: {} });

async function send(text: string, signature: string) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-vibed-event": "test.ping", "x-vibed-test": "1", "x-vibed-signature": signature }, body: text, redirect: "error" });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as { duplicate?: boolean } };
}
const sign = (text: string) => createHmac("sha256", secret).update(text).digest("hex");

const wrong = await send(body, "0".repeat(64));
const first = await send(body, sign(body));
const again = await send(body, sign(body));
const refused = await send(live, sign(live));
const results = {
  "a wrong signature is refused": wrong.status === 401,
  "a signed event is accepted": first.status === 200 && first.body.duplicate === false,
  "the same event again counts once": again.status === 200 && again.body.duplicate === true,
  "a live-mode event is refused": refused.status === 400,
};
for (const [name, ok] of Object.entries(results)) console.info(`${ok ? "ok     " : "FAILED "} ${name}`);
console.info(`Saved ${saveEvidence("webhook-self-signed", { label: "local signed fixture, not sent by Vibed", at: new Date().toISOString(), results })}`);
console.info("Next: press Send test event in Vibed’s dashboard, then run pnpm verify:config. It shows when Vibed itself last got through.");
process.exit(Object.values(results).every(Boolean) ? 0 : 1);
