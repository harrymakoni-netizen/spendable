import { route } from "@/server/http";
import { getPaydayForLead } from "@/server/paydays";
import { reconcilePayday } from "@/server/payouts";
import { requireLead } from "@/server/session";
import { z } from "zod";

/** Checks the networks for anything in flight, then returns the latest state. */
export const POST = route("paydays.check", z.object({ force: z.boolean().default(false) }).strict(), async ({ body, params }) => {
  const person = await requireLead();
  await reconcilePayday(person, params.id!, body.force);
  return getPaydayForLead(person, params.id!);
});
