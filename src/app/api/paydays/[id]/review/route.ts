import { Empty, route } from "@/server/http";
import { reviewPayday } from "@/server/payouts";
import { requireLead } from "@/server/session";

export const POST = route("paydays.review", Empty, async ({ params }) => reviewPayday(await requireLead(), params.id!));
