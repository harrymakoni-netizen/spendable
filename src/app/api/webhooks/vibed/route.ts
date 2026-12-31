import { isIntegration } from "@/config/env";
import { errorResponse, json } from "@/server/http";
import { log } from "@/server/log";
import { acceptVibedWebhook, processWebhooks } from "@/server/webhooks";
import { after } from "next/server";

export async function POST(request: Request) {
  if (!isIntegration()) return json({ error: { code: "DEMO_ONLY", message: "Webhooks are off on this server." } }, 503);
  try {
    const raw = new Uint8Array(await request.arrayBuffer());
    const outcome = await acceptVibedWebhook(raw, request.headers.get("x-vibed-signature"), request.headers.get("x-vibed-test"));
    if (!outcome.accepted) return json({ received: false }, outcome.status);
    after(() => processWebhooks().catch((error: unknown) => log("error", "webhook_processing", { error })));
    return json({ received: true, duplicate: outcome.duplicate });
  } catch (error) {
    return errorResponse(error, "webhooks.vibed");
  }
}
