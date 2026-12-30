import { refreshCard } from "@/server/cards";
import { Empty, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("card.refresh", Empty, async ({ params }) => refreshCard(await requirePerson(), params.id!));
