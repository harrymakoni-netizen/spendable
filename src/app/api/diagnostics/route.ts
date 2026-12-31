import { checkServices, checkSettings } from "@/config/checks";
import { notFound } from "@/server/errors";
import { Empty, rateLimit, route } from "@/server/http";
import { requirePerson } from "@/server/session";

/** The full setup report, for staff. Everyone else is told it doesn’t exist. */
export const GET = route("diagnostics", Empty, async () => {
  const person = await requirePerson();
  if (!person.isStaff) throw notFound();
  await rateLimit(`diagnostics:${person.id}`, 6, 60);
  return { settings: checkSettings(process.env), services: await checkServices(process.env) };
});
