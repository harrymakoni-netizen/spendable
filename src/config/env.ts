import { z } from "zod";

/**
 * Server configuration. The mode is chosen here, by the person who runs the
 * server. No request, cookie or browser setting can change it.
 *
 *   demo         no database, no providers. The guided example only.
 *   integration  Base Sepolia, Solana devnet and the Vibed sandbox.
 *
 * There is no production mode. Asking for one stops the server.
 */

const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const Schema = z.object({
  SPENDABLE_MODE: z.enum(["demo", "integration"], {
    error: "SPENDABLE_MODE must be “demo” or “integration”. Real-money operation is not available in this build.",
  }).default("demo"),
  PROVIDER_STACK: z.enum(["testnet", "local"]).default("testnet"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),
  DATABASE_URL: optional,
  AUTH_PROVIDER: z.enum(["supabase", "local"]).default("supabase"),
  SUPABASE_URL: optional,
  SUPABASE_PUBLISHABLE_KEY: optional,
  BASE_SEPOLIA_RPC_URL: optional,
  SOLANA_DEVNET_RPC_URL: optional,
  CIRCLE_IRIS_URL: optional,
  CCTP_SPEED: z.enum(["fast", "standard"]).default("fast"),
  VIBED_API_KEY: optional,
  VIBED_WEBHOOK_SECRET: optional,
  VIBED_BASE_URL: optional,
  CRON_SECRET: optional,
  VERCEL_ENV: optional,
});

export type Env = z.infer<typeof Schema> & {
  baseRpcUrl: string;
  solanaRpcUrl: string;
  irisUrl: string;
  vibedBaseUrl: string;
  /** Tag stored on every record, so local stand-ins can never be counted as testnet evidence. */
  environment: "testnet" | "local_stack";
};

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Spendable can’t start with this configuration:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

const TESTNET = {
  baseRpcUrl: "https://sepolia.base.org",
  solanaRpcUrl: "https://api.devnet.solana.com",
  irisUrl: "https://iris-api-sandbox.circle.com",
  vibedBaseUrl: "https://vibed.cards",
};

function isLoopback(url: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  const parsed = Schema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`));
  }
  const raw = parsed.data;
  const problems: string[] = [];
  const env: Env = {
    ...raw,
    baseRpcUrl: raw.BASE_SEPOLIA_RPC_URL ?? TESTNET.baseRpcUrl,
    solanaRpcUrl: raw.SOLANA_DEVNET_RPC_URL ?? TESTNET.solanaRpcUrl,
    irisUrl: raw.CIRCLE_IRIS_URL ?? TESTNET.irisUrl,
    vibedBaseUrl: raw.VIBED_BASE_URL ?? TESTNET.vibedBaseUrl,
    environment: raw.PROVIDER_STACK === "local" ? "local_stack" : "testnet",
  };

  if (raw.VIBED_API_KEY && !raw.VIBED_API_KEY.startsWith("vbd_test_")) {
    problems.push("VIBED_API_KEY must be a sandbox key that starts with vbd_test_. Live keys are refused.");
  }
  if (/mainnet/i.test(`${env.baseRpcUrl} ${env.solanaRpcUrl}`)) {
    problems.push("RPC URLs must point at Base Sepolia and Solana devnet. A mainnet URL was found.");
  }

  if (raw.SPENDABLE_MODE === "integration") {
    if (!raw.DATABASE_URL) problems.push("DATABASE_URL is required in integration mode.");
    if (raw.AUTH_PROVIDER === "supabase" && (!raw.SUPABASE_URL || !raw.SUPABASE_PUBLISHABLE_KEY)) {
      problems.push("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required when AUTH_PROVIDER=supabase.");
    }
    if (raw.AUTH_PROVIDER === "local" && (raw.VERCEL_ENV || !isLoopback(raw.APP_ORIGIN))) {
      problems.push("AUTH_PROVIDER=local writes sign-in codes to a local file and only runs on localhost.");
    }
    if (raw.PROVIDER_STACK === "local") {
      if (raw.VERCEL_ENV) problems.push("PROVIDER_STACK=local can’t be deployed.");
      for (const [name, url] of [
        ["BASE_SEPOLIA_RPC_URL", env.baseRpcUrl],
        ["SOLANA_DEVNET_RPC_URL", env.solanaRpcUrl],
        ["CIRCLE_IRIS_URL", env.irisUrl],
        ["VIBED_BASE_URL", env.vibedBaseUrl],
      ] as const) {
        if (!isLoopback(url)) problems.push(`${name} must be a localhost address when PROVIDER_STACK=local.`);
      }
    } else {
      if (env.irisUrl !== TESTNET.irisUrl) problems.push("CIRCLE_IRIS_URL must be Circle’s sandbox host.");
      if (env.vibedBaseUrl !== TESTNET.vibedBaseUrl) problems.push("VIBED_BASE_URL must be https://vibed.cards.");
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);
  return env;
}

let cached: Env | undefined;
export function env(): Env {
  cached ??= loadEnv(process.env);
  return cached;
}

export function isIntegration(): boolean {
  return env().SPENDABLE_MODE === "integration";
}
