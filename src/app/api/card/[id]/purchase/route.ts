import { TestPurchase, testPurchase } from "@/server/cards";
import { route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("card.purchase", TestPurchase, async ({ body, params }) => testPurchase(await requirePerson(), params.id!, body.outcome));
