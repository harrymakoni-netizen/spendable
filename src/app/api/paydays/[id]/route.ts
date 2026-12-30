import { Empty, route } from "@/server/http";
import { deletePayday, getPaydayForLead } from "@/server/paydays";
import { requireLead } from "@/server/session";

export const GET = route("paydays.get", Empty, async ({ params }) => getPaydayForLead(await requireLead(), params.id!));
export const DELETE = route("paydays.delete", Empty, async ({ params }) => deletePayday(await requireLead(), params.id!));
