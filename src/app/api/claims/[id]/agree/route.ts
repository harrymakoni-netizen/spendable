import { agree, Agreement } from "@/server/claims";
import { route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("claims.agree", Agreement, async ({ body, params }) => agree(await requirePerson(), params.id!, body));
