/** Read-only check of every external service this setup needs. Sends nothing and prints no secrets. */
import postgres from "postgres";
import { ConfigError, loadEnv } from "../src/config/env";
import { createBaseProvider } from "../src/providers/base";
import { createCircleProvider } from "../src/providers/circle";
import { createSolanaProvider } from "../src/providers/solana";
import { createVibedProvider } from "../src/providers/vibed";
import { explain, loadLocalEnv, stop } from "./lib";

loadLocalEnv();
let config;
try {
  config = loadEnv(process.env);
} catch (error) {
  stop(error instanceof ConfigError ? error.message : explain(error));
}
let failed = false;
async function check(name: string, work: () => Promise<string>) {
  try {
    console.info(`ok      ${name}: ${await work()}`);
  } catch (error) {
    failed = true;
    console.info(`FAILED  ${name}: ${explain(error)}`);
  }
}
console.info(`Mode ${config.SPENDABLE_MODE}, environment ${config.environment}\n`);
if (config.DATABASE_URL) {
  await check("Database", async () => {
    const sql = postgres(config.DATABASE_URL!, { max: 1, prepare: false, connect_timeout: 8 });
    try {
      const [row] = await sql`select count(*)::int as n, bool_and(relrowsecurity) as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r'`;
      if (!row!.n) throw new Error("connected, but the migrations haven’t been applied");
      if (!row!.rls) throw new Error("a table is missing row level security");
      await sql.begin((tx) => tx`set local role authenticated`);
      return `${row!.n} tables, row security on all of them`;
    } finally {
      await sql.end();
    }
  });
} else console.info("skipped Database: DATABASE_URL isn’t set");
await check("Base Sepolia", async () => `block ${await createBaseProvider({ rpcUrl: config.baseRpcUrl, minConfirmations: 5 }).client.getBlockNumber()}, chain ${await createBaseProvider({ rpcUrl: config.baseRpcUrl, minConfirmations: 5 }).client.getChainId()}`);
await check("Solana devnet", async () => `slot ${await createSolanaProvider({ rpcUrl: config.solanaRpcUrl }).rpc.getSlot().send()}`);
await check("Circle sandbox fee, 10 USDC to a new account", async () => {
  const fees = await createCircleProvider({ baseUrl: config.irisUrl, speed: config.CCTP_SPEED }).getFees(10_000_000n, true);
  return `at most ${Number(fees.maxFee) / 1e6} USDC (${config.CCTP_SPEED})`;
});
const vibed = createVibedProvider({ baseUrl: config.vibedBaseUrl, apiKey: config.VIBED_API_KEY });
await check("Vibed prices", async () => {
  const p = await vibed.getPricing();
  return `new online card $${Number(p.issueCents) / 100}, load ${Number(p.loadFeeBps) / 100}% + $${Number(p.loadFixedCents) / 100}, minimum $${Number(p.minLoadCents) / 100}`;
});
if (!config.VIBED_API_KEY) console.info("skipped Vibed sandbox key: VIBED_API_KEY isn’t set");
if (!config.VIBED_WEBHOOK_SECRET) console.info("skipped Vibed webhooks: VIBED_WEBHOOK_SECRET isn’t set");
process.exit(failed ? 1 : 0);
