import { bindInvite } from "@/server/claims";
import { AppError } from "@/server/errors";
import { Empty, rateLimit, route } from "@/server/http";
import { currentInviteId, requirePerson } from "@/server/session";

export const POST = route("claims.bind", Empty, async () => {
  const person = await requirePerson();
  await rateLimit(`bind:${person.id}`, 20, 600);
  const inviteId = await currentInviteId();
  if (!inviteId) throw new AppError(410, "LINK_DEAD", "Open your invitation link again to continue.");
  return bindInvite(person, inviteId);
});
