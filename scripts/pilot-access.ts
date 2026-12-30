/**
 * Who may create test payouts.
 *   pnpm pilot:access add person@example.com
 *   pnpm pilot:access add me@example.com --staff     (never counted in activity)
 *   pnpm pilot:access revoke person@example.com
 *   pnpm pilot:access list
 */
import postgres from "postgres";
import { has, loadLocalEnv, stop } from "./lib";

loadLocalEnv();
const sql = postgres(process.env.DATABASE_URL ?? stop("Set DATABASE_URL in .env.local first."), { max: 1, prepare: false });
const [action, raw] = process.argv.slice(2);
const email = raw?.trim().toLowerCase();
if (action === "list") {
  for (const row of await sql`select email, is_staff, revoked_at from public.tester_access order by email`) {
    console.info(`${row.email}${row.is_staff ? "  staff" : ""}${row.revoked_at ? "  revoked" : ""}`);
  }
} else if (action === "add" && email?.includes("@")) {
  await sql`insert into public.tester_access (email, is_staff) values (${email}, ${has("--staff")})
    on conflict (email) do update set revoked_at = null, is_staff = excluded.is_staff`;
  console.info(`${email} can create test payouts.`);
} else if (action === "revoke" && email) {
  await sql`update public.tester_access set revoked_at = now() where email = ${email}`;
  await sql`delete from public.app_sessions where email = ${email}`;
  console.info(`${email} is signed out and can’t create payouts.`);
} else {
  console.info("Use: add <email> [--staff], revoke <email>, or list");
}
await sql.end();
