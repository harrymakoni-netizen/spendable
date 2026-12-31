/**
 * Runs the whole live flow on one computer: a real Postgres, a real local EVM,
 * and stand-ins for Solana, Circle and Vibed. Everything is wiped each time.
 *
 *   pnpm local            development server on http://localhost:3000
 *   pnpm local --start    production build (run pnpm build first)
 *   pnpm local --no-cards payouts without a Vibed key
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { startPostgres } from "../tests/support/postgres";
import { leadAccount, startProviders } from "../tests/support/stack";
import { has, option, ROOT } from "./lib";

const port = Number(option("--port") ?? 3000);
const origin = `http://localhost:${port}`;
const secret = "local-webhook-secret";
const folder = path.join(ROOT, ".local");
mkdirSync(folder, { recursive: true, mode: 0o777 });
rmSync(path.join(folder, "outbox.log"), { force: true });

const database = await startPostgres({ port: 54_329, dir: process.getuid?.() === 0 ? "/tmp/spendable-local" : folder, persistent: false });
const stack = await startProviders({ webhook: { url: `${origin}/api/webhooks/vibed`, secret }, blockTime: 1 });

const sql = postgres(database.url, { max: 1 });
await sql`insert into public.tester_access (email) values ('lead@example.com'), ('other-lead@example.com') on conflict do nothing`;
await sql.end();

const app = spawn(path.join(ROOT, "node_modules/.bin/next"), [has("--start") ? "start" : "dev", "-p", String(port)], {
  cwd: ROOT,
  stdio: "inherit",
  env: { ...process.env, ...stack.env, DATABASE_URL: database.url, APP_ORIGIN: origin, VIBED_WEBHOOK_SECRET: secret, CRON_SECRET: "local-cron-secret", ...(has("--no-cards") ? { VIBED_API_KEY: "" } : {}) },
});

console.info(`
Spendable, local stack
  Open            ${origin}/paydays/new
  Sign in as      lead@example.com   (codes appear in .local/outbox.log)
  Paying wallet   ${leadAccount.address}
                  Import anvil’s published test key into a spare wallet profile to sign, and
                  point its Base Sepolia RPC at ${stack.env.BASE_SEPOLIA_RPC_URL}.
These are stand-ins. Nothing here proves anything about Circle, Solana or Vibed.
`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  app.kill();
  await stack.stop().catch(() => undefined);
  await database.stop().catch(() => undefined);
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
app.on("exit", () => void shutdown());
