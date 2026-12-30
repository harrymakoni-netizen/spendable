import { route } from "@/server/http";
import { saveTemplate } from "@/server/paydays";
import { requireLead } from "@/server/session";
import { z } from "zod";

export const POST = route("paydays.template", z.object({ name: z.string().trim().min(1).max(80) }).strict(), async ({ body, params }) =>
  saveTemplate(await requireLead(), params.id!, body.name),
);
