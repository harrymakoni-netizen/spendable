import { chooseNetwork } from "@/server/claims";
import { route } from "@/server/http";
import { requirePerson } from "@/server/session";
import { z } from "zod";

export const POST = route("claims.choice", z.object({ chain: z.enum(["base", "solana"]) }).strict(), async ({ body, params }) =>
  chooseNetwork(await requirePerson(), params.id!, body.chain),
);
