import { route, Uuid } from "@/server/http";
import { revokeInvite } from "@/server/paydays";
import { requireLead } from "@/server/session";
import { z } from "zod";

const Body = z.object({ allocationId: Uuid }).strict();

export const POST = route("paydays.revoke", Body, async ({ body, params }) => revokeInvite(await requireLead(), params.id!, body.allocationId));
