/**
 * Shows your own demonstration payments on the public /verify page.
 *   pnpm pilot:proof add me@example.com          says what will be public
 *   pnpm pilot:proof add me@example.com --yes    agrees to it
 *   pnpm pilot:proof remove me@example.com
 *
 * Staff accounts only. The payer and the person paid must both agree, and only
 * the account’s owner should run this for it.
 */
import postgres from "postgres";
import { has, loadLocalEnv, stop } from "./lib";

loadLocalEnv();
const [action, raw] = process.argv.slice(2);
const email = raw?.trim().toLowerCase();
if (!email || !["add", "remove"].includes(action ?? "")) stop("Use: add <email> [--yes], or remove <email>");
const sql = postgres(process.env.DATABASE_URL ?? stop("Set DATABASE_URL in .env.local first."), { max: 1, prepare: false });
const [person] = await sql`
  select p.id, p.is_staff or coalesce(t.is_staff, false) as staff from auth.users u join public.profiles p on p.id = u.id
  left join public.tester_access t on t.email = ${email} and t.revoked_at is null where lower(u.email) = ${email}`;
if (!person) stop("That account hasn’t signed in yet. Sign in to the site once, then run this again.");
if (action === "remove") {
  await sql`update public.profiles set public_proof_consent_at = null where id = ${person.id}`;
  console.info("Done. That account’s payments no longer appear on /verify. Explorer pages stay public.");
} else if (!person.staff) {
  stop("Only staff demonstration accounts can be shown. Real testers never are. Add it with: pnpm pilot:access add <email> --staff");
} else if (!has("--yes")) {
  console.info("This will show on the public site: network, amounts, fees, times and explorer links for this account’s received staff test payments, and the steps of its sandbox card orders.\nThe explorer pages show the wallet’s address and everything else it has done, so only do this for a throwaway test wallet.\nNames and emails are never shown.\n\nRun it again with --yes to agree.");
} else {
  await sql`update public.profiles set is_staff = true, public_proof_consent_at = now() where id = ${person.id}`;
  console.info("Agreed. Payments appear once the payer has agreed too.");
}
await sql.end();
