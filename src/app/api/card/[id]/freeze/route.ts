import { setCardFrozen } from "@/server/cards";
import { route } from "@/server/http";
import { requirePerson } from "@/server/session";
import { z } from "zod";

export const POST = route("card.freeze", z.object({ frozen: z.boolean() }).strict(), async ({ body, params }) =>
  setCardFrozen(await requirePerson(), params.id!, body.frozen),
);
