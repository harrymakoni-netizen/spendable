import { getClaim } from "@/server/claims";
import { Empty, route } from "@/server/http";
import { reconcileAllocation } from "@/server/payouts";
import { requirePerson } from "@/server/session";

export const GET = route("claims.get", Empty, async ({ params }) => {
  const person = await requirePerson();
  await reconcileAllocation(person, params.id!);
  return getClaim(person, params.id!);
});
