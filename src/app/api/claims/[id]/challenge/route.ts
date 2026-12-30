import { createChallenge } from "@/server/claims";
import { rateLimit, route } from "@/server/http";
import { requirePerson } from "@/server/session";
import { z } from "zod";

export const POST = route("claims.challenge", z.object({ address: z.string().max(80) }).strict(), async ({ body, params }) => {
  const person = await requirePerson();
  await rateLimit(`challenge:${person.id}`, 20, 600);
  return createChallenge(person, params.id!, body.address);
});
