import { createOrder, getCardPage, NewOrder } from "@/server/cards";
import { Empty, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const GET = route("card.get", Empty, async () => getCardPage(await requirePerson()));
export const POST = route("card.order", NewOrder, async ({ body }) => createOrder(await requirePerson(), body));
