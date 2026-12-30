import { route } from "@/server/http";
import { EditAmounts, editAmounts } from "@/server/paydays";
import { requireLead } from "@/server/session";

export const POST = route("paydays.amounts", EditAmounts, async ({ body, params }) => editAmounts(await requireLead(), params.id!, body));
