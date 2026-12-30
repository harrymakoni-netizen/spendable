import { route, Uuid } from "@/server/http";
import { preparePayment } from "@/server/payouts";
import { requireLead } from "@/server/session";
import { z } from "zod";

const Body = z.object({ allocationId: Uuid }).strict();

export const POST = route("paydays.prepare", Body, async ({ body, params }) => preparePayment(await requireLead(), params.id!, body.allocationId));
