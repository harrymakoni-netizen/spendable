import { Empty, route } from "@/server/http";
import { prepareApproval } from "@/server/payouts";
import { requireLead } from "@/server/session";

export const POST = route("paydays.approval", Empty, async ({ params }) => prepareApproval(await requireLead(), params.id!));
