/**
 * Deletes one person’s pilot data. Shows what would go, then needs --yes.
 *   pnpm pilot:delete person@example.com [--yes]
 */
import postgres from "postgres";
import { has, loadLocalEnv, stop } from "./lib";

loadLocalEnv();
const email = process.argv[2]?.trim().toLowerCase();
if (!email?.includes("@")) stop("Use: pnpm pilot:delete person@example.com [--yes]");
const sql = postgres(process.env.DATABASE_URL ?? stop("Set DATABASE_URL in .env.local first."), { max: 1, prepare: false });
const [open] = await sql`
  select count(*)::int as n from public.payout_attempts p join public.allocations a on a.id = p.allocation_id
  where a.email = ${email} and p.state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering', 'needs_attention')`;
if (open!.n > 0) stop("A payment to this person is still moving. Wait until it settles, then delete.");
const [led] = await sql`
  select count(*)::int as n from public.distributions d join auth.users u on u.id = d.created_by where lower(u.email) = ${email}`;
const [paid] = await sql`select count(*)::int as n from public.allocations where email = ${email}`;
console.info(`${email}: ${paid!.n} payment(s) received or invited, ${led!.n} payday(s) created.`);
if (!has("--yes")) {
  console.info("Nothing was deleted. Add --yes to delete their payments, cards, sessions, sign-in and any paydays they created. This can’t be undone.");
} else {
  await sql.begin(async (tx) => {
    await tx`delete from public.distributions where created_by in (select id from auth.users where lower(email) = ${email})`;
    // The payday total stays with the lead, so the person is anonymised there and not removed from the sum.
    await tx`delete from public.invites where allocation_id in (select id from public.allocations where email = ${email})`;
    await tx`delete from public.wallet_challenges where allocation_id in (select id from public.allocations where email = ${email})`;
    await tx`delete from public.usage_events where allocation_id in (select id from public.allocations where email = ${email})`;
    await tx`update public.allocations set display_name = 'Removed', email = 'removed-' || id::text || '@invalid', recipient_id = null, destination_address = null where email = ${email}`;
    await tx`update public.payout_attempts set expected = '{}', call = '{}', message_body = null, attestation = null
      where allocation_id in (select id from public.allocations where email like 'removed-%@invalid') and state in ('received', 'rejected', 'released', 'failed', 'prepared')`;
    await tx`delete from public.tester_access where email = ${email}`;
    await tx`delete from auth.users where lower(email) = ${email}`;
  });
  console.info("Deleted. Transactions on public test networks can’t be removed.");
}
await sql.end();
