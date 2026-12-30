import { openInvite } from "@/server/claims";
import { clientKey, rateLimit, route } from "@/server/http";
import { setInviteSession } from "@/server/session";
import { z } from "zod";

export const POST = route("claims.open", z.object({ token: z.string().max(100) }).strict(), async ({ body, request }) => {
  await rateLimit(`open:${clientKey(request)}`, 30, 600);
  const { inviteId } = await openInvite(body.token);
  await setInviteSession(inviteId);
});
