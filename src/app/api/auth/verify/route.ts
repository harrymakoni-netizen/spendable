import { verifyCode } from "@/server/auth";
import { clientKey, rateLimit, route } from "@/server/http";
import { startSession } from "@/server/session";
import { z } from "zod";

const Body = z.object({ email: z.email().max(200), code: z.string().regex(/^\d{6,10}$/) }).strict();

export const POST = route("auth.verify", Body, async ({ body, request }) => {
  await rateLimit(`verify-ip:${clientKey(request)}`, 40, 600);
  await rateLimit(`verify:${body.email.toLowerCase()}`, 8, 600);
  const person = await verifyCode(body.email, body.code);
  await startSession(person.id, person.email);
});
