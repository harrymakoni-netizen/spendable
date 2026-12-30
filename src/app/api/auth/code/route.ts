import { requestCode } from "@/server/auth";
import { clientKey, rateLimit, route } from "@/server/http";
import { z } from "zod";

export const POST = route("auth.code", z.object({ email: z.email().max(200) }).strict(), async ({ body, request }) => {
  await rateLimit(`otp-ip:${clientKey(request)}`, 20, 600);
  await rateLimit(`otp:${body.email.toLowerCase()}`, 4, 600);
  await requestCode(body.email);
});
