import postgres from "postgres";
import { NETWORKS } from "./networks";
import { ConfigError, loadEnv, type Env } from "./env";
import { SCHEMA_VERSION } from "./schema";
import { createBaseProvider } from "@/providers/base";
import { createCircleProvider } from "@/providers/circle";
import { createSolanaProvider } from "@/providers/solana";
import { createVibedProvider } from "@/providers/vibed";

/**
 * Detailed setup checks, one per setting and service. For the person who runs
 * the server only: `pnpm verify:config`, or /api/diagnostics signed in as staff.
 * Never returns a value of any setting.
 */
export type Check = { name: string; state: "ok" | "missing" | "wrong" | "failed" | "skipped"; note: string };

type Need = "always" | "payouts" | "cards" | "optional";
/** Every setting the server reads. docs/PILOT_SETUP.md lists the same names, and a test keeps them equal. */
export const SETTINGS: Record<string, { need: Need; valid?: (value: string) => string | null }> = {
  SPENDABLE_MODE: { need: "always", valid: (v) => (["demo", "integration"].includes(v) ? null : "must be demo or integration") },
  APP_ORIGIN: { need: "always", valid: (v) => (/^https?:\/\/[^/]+$/.test(v) ? null : "must be an address with no path or final slash") },
  DATABASE_URL: { need: "payouts", valid: (v) => (/^postgres(ql)?:\/\//.test(v) ? null : "must start with postgresql://") },
  SUPABASE_URL: { need: "payouts", valid: (v) => (/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(v) ? null : "must look like https://<project>.supabase.co") },
  SUPABASE_PUBLISHABLE_KEY: { need: "payouts", valid: (v) => (/^sb_secret_|service_role/.test(v) ? "this is a secret key, so use the publishable one" : null) },
  CRON_SECRET: { need: "payouts", valid: (v) => (v.length >= 24 ? null : "must be at least 24 characters") },
  VIBED_API_KEY: { need: "cards", valid: (v) => (v.startsWith("vbd_test_") ? null : "must be a sandbox key that starts with vbd_test_") },
  VIBED_WEBHOOK_SECRET: { need: "cards" },
  BASE_SEPOLIA_RPC_URL: { need: "optional" },
  SOLANA_DEVNET_RPC_URL: { need: "optional" },
  CCTP_SPEED: { need: "optional", valid: (v) => (["fast", "standard"].includes(v) ? null : "must be fast or standard") },
  PROVIDER_STACK: { need: "optional" },
  AUTH_PROVIDER: { need: "optional" },
  CIRCLE_IRIS_URL: { need: "optional" },
  VIBED_BASE_URL: { need: "optional" },
  VERCEL_ENV: { need: "optional" },
};

export function checkSettings(source: Record<string, string | undefined>): Check[] {
  return Object.entries(SETTINGS).map(([name, { need, valid }]): Check => {
    const value = source[name]?.trim();
    if (value) {
      const problem = valid?.(value);
      return problem ? { name, state: "wrong", note: problem } : { name, state: "ok", note: "set" };
    }
    if (need === "optional") return { name, state: "skipped", note: "not set, so the default is used" };
    if (need === "always") return { name, state: "missing", note: name === "APP_ORIGIN" ? "needed for private links and sign-in" : "not set, so the site runs the example only" };
    return { name, state: "missing", note: need === "cards" ? "cards stay off without it" : "payouts can’t open without it" };
  });
}

/** Solana devnet’s first block. Anything else is a different network. */
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

const say = (error: unknown) => (error instanceof Error ? error.message.split("\n")[0]! : String(error)).replace(/\b\w+:\/\/\S+/g, "(address)").slice(0, 160);

async function check(name: string, work: () => Promise<string>): Promise<Check> {
  try {
    return { name, state: "ok", note: await work() };
  } catch (error) {
    return { name, state: "failed", note: say(error) };
  }
}
const skip = (name: string, note: string): Check => ({ name, state: "skipped", note });

export async function checkServices(source: Record<string, string | undefined>): Promise<Check[]> {
  let config: Env;
  try {
    config = loadEnv(source);
  } catch (error) {
    return (error instanceof ConfigError ? error.problems : [say(error)]).map((note) => ({ name: "Settings together", state: "wrong" as const, note }));
  }
  const real = config.environment === "testnet";
  const vibed = createVibedProvider({ baseUrl: config.vibedBaseUrl, apiKey: config.VIBED_API_KEY });
  const out: Promise<Check>[] = [];

  if (config.DATABASE_URL) {
    const sql = postgres(config.DATABASE_URL, { max: 1, prepare: false, connect_timeout: 8, onnotice: () => {} });
    const database = (async () => {
      const results = [await check("Database connection", async () => { await sql`select 1`; return "connected"; })];
      if (results[0]!.state === "ok") {
        results.push(
          await check("Database version", async () => {
            const [row] = await sql`select version from spendable_internal.schema_version`.catch(() => []);
            if (row?.version !== SCHEMA_VERSION) throw new Error(`found ${row?.version ?? "none"}, need ${SCHEMA_VERSION}. Run pnpm db:migrate`);
            return `version ${row.version}`;
          }),
          await check("Row level security", async () => {
            const [row] = await sql`select count(*)::int as n, bool_and(relrowsecurity) as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r'`;
            if (!row!.n) throw new Error("no tables yet");
            if (!row!.rls) throw new Error("a table is missing row level security");
            await sql.begin((tx) => tx`set local role authenticated`);
            return `on all ${row!.n} tables`;
          }),
          await check("Approved testers", async () => {
            const [row] = await sql`select count(*)::int as n from public.tester_access where revoked_at is null`;
            if (!row!.n) throw new Error("nobody can create a payout yet. Run pnpm pilot:access add <email> --staff");
            return `${row!.n}`;
          }),
          await check("Vibed webhook, received from Vibed", async () => {
            const [row] = await sql`select max(received_at) as at from public.webhook_events where provider = 'vibed'`;
            if (!row!.at) throw new Error("none yet. Press Send test event in Vibed’s dashboard");
            return `last one ${(row!.at as Date).toISOString()}`;
          }),
        );
      }
      await sql.end({ timeout: 2 });
      return results;
    })();
    out.push(...[0, 1, 2, 3, 4].map((i) => database.then((r) => r[i] ?? skip(["", "Database version", "Row level security", "Approved testers", "Vibed webhook, received from Vibed"][i]!, "needs the database"))));
  } else {
    out.push(Promise.resolve(skip("Database", "DATABASE_URL isn’t set")));
  }

  if (config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY) {
    out.push(check("Supabase email sign-in", async () => {
      const response = await fetch(new URL("/auth/v1/settings", config.SUPABASE_URL), { headers: { apikey: config.SUPABASE_PUBLISHABLE_KEY! }, signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error(`Supabase answered ${response.status}. Check the address and key`);
      const settings = (await response.json()) as { external?: { email?: boolean }; disable_signup?: boolean };
      if (!settings.external?.email) throw new Error("the Email provider is off");
      if (settings.disable_signup) throw new Error("new sign-ups are off, so invited people couldn’t get in");
      return "email on, sign-ups on. The email templates can only be checked by eye";
    }));
  } else {
    out.push(Promise.resolve(skip("Supabase email sign-in", "its settings aren’t set")));
  }

  const base = createBaseProvider({ rpcUrl: config.baseRpcUrl, minConfirmations: 5 });
  out.push(check("Base Sepolia", async () => {
    const id = await base.client.getChainId();
    if (id !== NETWORKS.base.chainId) throw new Error(`that address is chain ${id}, not ${NETWORKS.base.chainId}`);
    for (const [label, address] of [["USDC", NETWORKS.base.usdc], ["Circle’s contract", NETWORKS.base.tokenMessengerV2]] as const) {
      const code = await base.client.getCode({ address });
      if (!code || code === "0x") throw new Error(`${label} isn’t at the expected address`);
    }
    return `chain ${id}, USDC and Circle’s contract are there`;
  }));
  const { rpc } = createSolanaProvider({ rpcUrl: config.solanaRpcUrl });
  out.push(real ? check("Solana devnet", async () => {
    if ((await rpc.getGenesisHash().send()) !== DEVNET_GENESIS) throw new Error("that address isn’t Solana devnet");
    return "the right network";
  }) : Promise.resolve(skip("Solana devnet", "local stand-in")));
  out.push(check("Circle delivery fee, 360 USDC", async () => {
    const circle = createCircleProvider({ baseUrl: config.irisUrl, speed: config.CCTP_SPEED });
    const [ready, fresh] = [await circle.getFees(360_000_000n, false), await circle.getFees(360_000_000n, true)];
    return `${Number(ready.maxFee) / 1e6} USDC, or ${Number(fresh.maxFee) / 1e6} when Circle opens the USDC account`;
  }));
  out.push(check("Vibed prices", async () => {
    const p = await vibed.getPricing();
    return `new online card $${Number(p.issueCents) / 100}, load ${Number(p.loadFeeBps) / 100}% + $${Number(p.loadFixedCents) / 100}, at least $${Number(p.minLoadCents) / 100}`;
  }));
  out.push(config.VIBED_API_KEY && real ? check("Vibed sandbox key", async () => {
    const cents = await vibed.getSandboxBalance();
    return `accepted, sandbox balance $${Number(cents) / 100}`;
  }) : Promise.resolve(skip("Vibed sandbox key", config.VIBED_API_KEY ? "local stand-in" : "VIBED_API_KEY isn’t set")));

  if (config.APP_ORIGIN.startsWith("https://")) {
    out.push(check("The deployed site", async () => {
      const response = await fetch(new URL("/api/health", config.APP_ORIGIN), { signal: AbortSignal.timeout(8_000), cache: "no-store" });
      const body = (await response.json()) as { mode?: string; features?: { payouts: boolean; cards: boolean } };
      if (body.mode !== config.SPENDABLE_MODE) throw new Error(`it’s running in ${body.mode} mode, but this file says ${config.SPENDABLE_MODE}. Settings only apply after a redeploy`);
      return `${body.mode} mode, payouts ${body.features?.payouts ? "on" : "off"}, cards ${body.features?.cards ? "on" : "off"}`;
    }));
  }
  return Promise.all(out);
}
