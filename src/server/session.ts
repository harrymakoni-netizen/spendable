import "server-only";
import { cookies } from "next/headers";
import { env, isIntegration } from "@/config/env";
import { db } from "./db";
import { hashSecret, looksLikeSecret, newSecret } from "./crypto";
import { AppError } from "./errors";

const SESSION_COOKIE = "spendable_session";
const INVITE_COOKIE = "spendable_invite";
const SESSION_HOURS = 12;
const INVITE_HOURS = 24;

export type Person = { id: string; email: string; isStaff: boolean; canLead: boolean };

function cookieOptions(hours: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env().APP_ORIGIN.startsWith("https://"),
    path: "/",
    maxAge: hours * 3600,
  };
}

export async function startSession(userId: string, email: string): Promise<void> {
  const secret = newSecret();
  await db()`
    insert into public.app_sessions (id_hash, user_id, email, expires_at)
    values (${hashSecret(secret)}, ${userId}, ${email}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  (await cookies()).set(SESSION_COOKIE, secret, cookieOptions(SESSION_HOURS));
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const secret = jar.get(SESSION_COOKIE)?.value;
  if (looksLikeSecret(secret)) await db()`delete from public.app_sessions where id_hash = ${hashSecret(secret)}`;
  jar.delete(SESSION_COOKIE);
  jar.delete(INVITE_COOKIE);
}

export async function currentPerson(): Promise<Person | null> {
  if (!isIntegration()) return null;
  const secret = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!looksLikeSecret(secret)) return null;
  const [row] = await db()<{ id: string; email: string; is_staff: boolean; can_lead: boolean }[]>`
    select s.user_id as id, s.email, p.is_staff or coalesce(t.is_staff, false) as is_staff,
           t.email is not null as can_lead
    from public.app_sessions s
    join public.profiles p on p.id = s.user_id
    left join public.tester_access t on t.email = s.email and t.revoked_at is null
    where s.id_hash = ${hashSecret(secret)} and s.expires_at > now()`;
  return row ? { id: row.id, email: row.email, isStaff: row.is_staff, canLead: row.can_lead } : null;
}

export async function requirePerson(): Promise<Person> {
  const person = await currentPerson();
  if (!person) throw new AppError(401, "SIGN_IN", "Your session has ended. Sign in again to continue.");
  return person;
}

export async function requireLead(): Promise<Person> {
  const person = await requirePerson();
  if (!person.canLead) {
    throw new AppError(403, "NOT_A_TESTER", "Creating test payouts is limited to approved testers during the pilot.");
  }
  return person;
}

export async function setInviteSession(inviteId: string): Promise<void> {
  const secret = newSecret();
  await db()`
    insert into public.invite_sessions (id_hash, invite_id, expires_at)
    values (${hashSecret(secret)}, ${inviteId}, now() + make_interval(hours => ${INVITE_HOURS}))`;
  (await cookies()).set(INVITE_COOKIE, secret, cookieOptions(INVITE_HOURS));
}

export async function currentInviteId(): Promise<string | null> {
  if (!isIntegration()) return null;
  const secret = (await cookies()).get(INVITE_COOKIE)?.value;
  if (!looksLikeSecret(secret)) return null;
  const [row] = await db()<{ invite_id: string }[]>`
    select invite_id from public.invite_sessions where id_hash = ${hashSecret(secret)} and expires_at > now()`;
  return row?.invite_id ?? null;
}
