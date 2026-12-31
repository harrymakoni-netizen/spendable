import "server-only";
import { env, isIntegration } from "@/config/env";
import { SCHEMA_VERSION } from "@/config/schema";
import { db } from "./db";
import { log } from "./log";

/** What a visitor may know about this server: which features work, and never why one doesn’t. */
export type Capabilities = {
  example: true;
  payouts: boolean;
  cards: boolean;
  environment: "testnet" | "local_stack" | null;
  /** “demo_only” was chosen by whoever runs the server. “unavailable” means something is wrong right now. */
  state: "open" | "demo_only" | "unavailable";
};

const DEMO_ONLY: Capabilities = { example: true, payouts: false, cards: false, environment: null, state: "demo_only" };
const FRESH_MS = 15_000;
let cached: { at: number; value: Capabilities } | undefined;

async function databaseReady(): Promise<boolean> {
  try {
    const query = db()<{ version: number }[]>`select version from spendable_internal.schema_version`;
    const slow = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The database took too long.")), 4_000).unref());
    const [row] = await Promise.race([query, slow]);
    if ((row?.version ?? 0) >= SCHEMA_VERSION) return true;
    log("error", "schema_behind", { found: row?.version ?? 0, needed: SCHEMA_VERSION });
  } catch (error) {
    log("error", "database_unavailable", { error });
  }
  return false;
}

export async function capabilities(): Promise<Capabilities> {
  if (!isIntegration()) return DEMO_ONLY;
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.value;
  const payouts = await databaseReady();
  const value: Capabilities = {
    example: true,
    payouts,
    // Payouts never depend on cards. Without a sandbox key the card controls are switched off and say so.
    cards: payouts && Boolean(env().VIBED_API_KEY),
    environment: env().environment,
    state: payouts ? "open" : "unavailable",
  };
  cached = { at: Date.now(), value };
  return value;
}
/** Tests change the setup between checks. */
export function forgetCapabilities(): void {
  cached = undefined;
}
