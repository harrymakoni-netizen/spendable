import { compareCosts } from "@/server/claims";
import { Empty, rateLimit, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("claims.costs", Empty, async ({ params }) => {
  const person = await requirePerson();
  await rateLimit(`costs:${person.id}`, 60, 600);
  return compareCosts(person, params.id!);
});
