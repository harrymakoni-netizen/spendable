import { env, isIntegration } from "@/config/env";
import { json } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET() {
  return json({ ok: true, mode: env().SPENDABLE_MODE, environment: isIntegration() ? env().environment : null, mainnet: false });
}
