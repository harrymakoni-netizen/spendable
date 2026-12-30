import { route, Uuid } from "@/server/http";
import { unlockPayment } from "@/server/payouts";
import { requireLead } from "@/server/session";
import { z } from "zod";

const Body = z.object({ allocationId: Uuid }).strict();

export const POST = route("paydays.unlock", Body, async ({ body, params }) => unlockPayment(await requireLead(), params.id!, body.allocationId));
