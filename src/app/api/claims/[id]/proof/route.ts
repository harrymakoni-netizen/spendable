import { Proof, proveWallet } from "@/server/claims";
import { route } from "@/server/http";
import { requirePerson } from "@/server/session";

export const POST = route("claims.proof", Proof, async ({ body, params }) => proveWallet(await requirePerson(), params.id!, body));
