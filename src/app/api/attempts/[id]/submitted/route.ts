import { route } from "@/server/http";
import { submitHash } from "@/server/payouts";
import { requireLead } from "@/server/session";
import { z } from "zod";

export const POST = route("attempts.submitted", z.object({ txHash: z.string().regex(/^0x[0-9a-f]{64}$/i) }).strict(), async ({ body, params }) =>
  submitHash(await requireLead(), params.id!, body.txHash.toLowerCase()),
);
