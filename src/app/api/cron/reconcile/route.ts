import { env, isIntegration } from "@/config/env";
import { syncOpenOrders } from "@/server/cards";
import { sameBytes } from "@/server/crypto";
import { errorResponse, json } from "@/server/http";
import { reconcileDue } from "@/server/payouts";
import { processWebhooks } from "@/server/webhooks";

export const maxDuration = 60;

/** One short pass over anything unfinished. Vercel Cron sends CRON_SECRET as a bearer token. */
export async function GET(request: Request) {
  const secret = isIntegration() ? env().CRON_SECRET : undefined;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !sameBytes(Buffer.from(given), Buffer.from(`Bearer ${secret}`))) return json({ ok: false }, 401);
  try {
    const { checked } = await reconcileDue(8);
    const events = await processWebhooks(20);
    const orders = await syncOpenOrders(8);
    return json({ ok: true, payments: checked, events, orders });
  } catch (error) {
    return errorResponse(error, "cron.reconcile");
  }
}
