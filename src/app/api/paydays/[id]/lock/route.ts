import { route } from "@/server/http";
import { Lock, lockPayments } from "@/server/payouts";
import { requireLead } from "@/server/session";

export const POST = route("paydays.lock", Lock, async ({ body, params }) => lockPayments(await requireLead(), params.id!, body));
