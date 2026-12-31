import { env } from "@/config/env";
import { capabilities } from "@/server/capabilities";
import { json } from "@/server/http";

export const dynamic = "force-dynamic";

/** Safe for anyone: which features work, and nothing about why one doesn’t. */
export async function GET() {
  const { payouts, cards, environment } = await capabilities();
  return json({ ok: true, mode: env().SPENDABLE_MODE, environment, mainnet: false, features: { example: true, payouts, cards } });
}
