import { activateCard } from "@/server/cards";
import { Empty, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("card.activate", Empty, async ({ params }) => activateCard(await requirePerson(), params.id!));
