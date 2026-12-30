import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ConfigError, loadEnv } from "@/config/env";
import { redact } from "@/server/log";
import { guard } from "@/server/impact";

const good = { SPENDABLE_MODE: "integration", DATABASE_URL: "postgresql://x", SUPABASE_URL: "https://a.supabase.co", SUPABASE_PUBLISHABLE_KEY: "k" };

describe("configuration", () => {
  it("starts the demo with nothing set", () => {
    const env = loadEnv({});
    expect(env.SPENDABLE_MODE).toBe("demo");
  });
  it("has no production mode", () => expect(() => loadEnv({ SPENDABLE_MODE: "production" })).toThrow(ConfigError));
  it("accepts a testnet setup", () => expect(loadEnv(good).environment).toBe("testnet"));
  it.each([
    [{ ...good, VIBED_API_KEY: "vbd_live_abc" }, /sandbox key/],
    [{ ...good, SOLANA_DEVNET_RPC_URL: "https://api.mainnet-beta.solana.com" }, /mainnet/],
    [{ ...good, BASE_SEPOLIA_RPC_URL: "https://base-mainnet.example.com" }, /mainnet/],
    [{ ...good, CIRCLE_IRIS_URL: "https://iris-api.circle.com" }, /sandbox host/],
    [{ ...good, VIBED_BASE_URL: "https://evil.example" }, /vibed\.cards/],
    [{ ...good, DATABASE_URL: "" }, /DATABASE_URL/],
    [{ ...good, PROVIDER_STACK: "local" }, /localhost/],
    [{ ...good, AUTH_PROVIDER: "local", APP_ORIGIN: "https://spendable.example" }, /only runs on localhost/],
    [{ ...good, AUTH_PROVIDER: "local", VERCEL_ENV: "preview" }, /only runs on localhost/],
  ])("refuses unsafe setup %#", (source, message) => expect(() => loadEnv(source)).toThrow(message));

  it("ships no mainnet token or program settings", () => {
    const text = readFileSync("src/config/networks.ts", "utf8");
    for (const mainnet of ["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d"]) {
      expect(text).not.toContain(mainnet);
    }
  });
});

describe("logs", () => {
  it("masks secrets and personal details wherever they appear", () => {
    const line = redact(
      `key vbd_test_abc123 Bearer xyz /claim/${"a".repeat(43)} maya@example.com 4242424242424242 0x${"1".repeat(40)} postgresql://u:p@h/db`,
    );
    for (const secret of ["abc123", "xyz", "aaaa", "maya@", "42424242", "1111", "u:p"]) expect(line).not.toContain(secret);
  });
});

describe("evidence counts", () => {
  it("shows honest zeros and withholds small groups", () => {
    expect(guard(0)).toEqual({ value: 0, withheld: false });
    expect(guard(3)).toEqual({ value: 5, withheld: true });
    expect(guard(5)).toEqual({ value: 5, withheld: false });
  });
});
