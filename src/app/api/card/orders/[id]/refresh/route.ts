import { refreshOrder } from "@/server/cards";
import { Empty, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("card.order.refresh", Empty, async ({ params }) => refreshOrder(await requirePerson(), params.id!));
