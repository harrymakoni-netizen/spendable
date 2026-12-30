import { route } from "@/server/http";
import { closeUnsent } from "@/server/payouts";
import { requireLead } from "@/server/session";
import { z } from "zod";

export const POST = route("attempts.close", z.object({ reason: z.enum(["rejected", "abandoned"]) }).strict(), async ({ body, params }) =>
  closeUnsent(await requireLead(), params.id!, body.reason),
);
