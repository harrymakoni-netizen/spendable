import { Empty, route } from "@/server/http";
import { markSignatureRequested } from "@/server/payouts";
import { requireLead } from "@/server/session";

export const POST = route("attempts.opened", Empty, async ({ params }) => markSignatureRequested(await requireLead(), params.id!));
