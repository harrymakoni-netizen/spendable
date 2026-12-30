import "server-only";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/config/env";
import { normalizeEmail } from "@/domain/split";
import { ProviderError } from "@/providers/errors";
import { hashSecret, newOtp, sameBytes } from "./crypto";
import { db, transaction } from "./db";
import { AppError } from "./errors";
import { log } from "./log";

/**
 * Email codes. Supabase sends and checks them in integration mode. On a
 * developer’s machine AUTH_PROVIDER=local writes the code to .local/outbox.log.
 */

async function mayRequestCode(email: string): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`
    select exists (select 1 from public.tester_access where email = ${email} and revoked_at is null)
        or exists (
          select 1 from public.allocations a
          join public.invites i on i.allocation_id = a.id
          where a.email = ${email} and i.revoked_at is null and (i.expires_at > now() or i.claimed_at is not null)
        ) as ok`;
  return row!.ok;
}

function supabase() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
  return createClient(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Always answers the same way, so it can’t be used to find out who was invited. */
export async function requestCode(rawEmail: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  if (!(await mayRequestCode(email))) return;
  if (env().AUTH_PROVIDER === "supabase") {
    const { error } = await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) {
      log("warn", "otp_send_failed", { code: error.code ?? error.name });
      throw new ProviderError("supabase", "OTP_SEND", "We couldn’t send a code just now. Wait a minute and try again.", true);
    }
    return;
  }
  const code = newOtp();
  await db()`
    insert into auth.local_otps (email, code_hash, expires_at) values (${email}, ${hashSecret(code)}, now() + interval '10 minutes')
    on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`;
  const folder = path.join(process.cwd(), ".local");
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, "outbox.log"), `${JSON.stringify({ email, code, at: new Date().toISOString() })}\n`);
}

const wrongCode = () => new AppError(422, "WRONG_CODE", "That code didn’t work. Check the latest email, or ask for a new code.");

async function checkLocalCode(email: string, code: string): Promise<string> {
  const result = await transaction(async (tx) => {
    const [row] = await tx<{ code_hash: Buffer; attempts: number }[]>`
      select code_hash, attempts from auth.local_otps where email = ${email} and expires_at > now() for update`;
    if (!row || row.attempts >= 5) return null;
    if (!sameBytes(row.code_hash, hashSecret(code))) {
      await tx`update auth.local_otps set attempts = attempts + 1 where email = ${email}`;
      return null;
    }
    await tx`delete from auth.local_otps where email = ${email}`;
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (email) values (${email}) on conflict (email) do update set email = excluded.email returning id`;
    return user!.id;
  });
  if (!result) throw wrongCode();
  return result;
}

export async function verifyCode(rawEmail: string, code: string): Promise<{ id: string; email: string }> {
  const email = normalizeEmail(rawEmail);
  let id: string;
  if (env().AUTH_PROVIDER === "supabase") {
    const { data, error } = await supabase().auth.verifyOtp({ email, token: code, type: "email" });
    if (error || !data.user?.email || normalizeEmail(data.user.email) !== email) throw wrongCode();
    id = data.user.id;
  } else {
    id = await checkLocalCode(email, code);
  }
  await db()`insert into public.profiles (id) values (${id}) on conflict (id) do nothing`;
  return { id, email };
}
