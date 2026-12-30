import { paySandboxOrder } from "@/server/cards";
import { Empty, route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("card.order.pay", Empty, async ({ params }) => paySandboxOrder(await requirePerson(), params.id!));
