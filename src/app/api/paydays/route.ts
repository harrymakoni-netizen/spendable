import { rateLimit, route } from "@/server/http";
import { createPayday, CreatePayday } from "@/server/paydays";
import { requireLead } from "@/server/session";

export const POST = route("paydays.create", CreatePayday, async ({ body }) => {
  const person = await requireLead();
  await rateLimit(`payday:${person.id}`, 20, 3_600);
  return createPayday(person, body);
});
