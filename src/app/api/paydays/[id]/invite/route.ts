import { route, Uuid } from "@/server/http";
import { issueInvite } from "@/server/paydays";
import { requireLead } from "@/server/session";
import { z } from "zod";

const Body = z.object({ allocationId: Uuid }).strict();

export const POST = route("paydays.invite", Body, async ({ body, params }) => issueInvite(await requireLead(), params.id!, body.allocationId));
