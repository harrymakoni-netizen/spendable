import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkServices, checkSettings, SETTINGS } from "@/config/checks";
import { SCHEMA_VERSION } from "@/config/schema";

const read = (file: string) => readFileSync(file, "utf8");

describe("setup report", () => {
  it("knows every setting the server reads, and the guide lists the same ones", () => {
    const inCode = [...read("src/config/env.ts").matchAll(/^ {2}([A-Z][A-Z_]+): /gm)].map((m) => m[1]!).sort();
    expect(Object.keys(SETTINGS).sort()).toEqual(inCode);
    const inGuide = [...read("docs/PILOT_SETUP.md").matchAll(/^\| `([A-Z_]+)` \| /gm)].map((m) => m[1]!).sort();
    expect(inGuide).toEqual(inCode);
  });
  it("reports each setting on its own and never repeats a value", () => {
    const secret = "vbd_live_very_secret_value";
    const report = checkSettings({ SPENDABLE_MODE: "integration", APP_ORIGIN: "https://x.app/", DATABASE_URL: "mysql://user:hunter2@db", VIBED_API_KEY: secret, CRON_SECRET: "short" });
    const state = Object.fromEntries(report.map((r) => [r.name, r.state]));
    expect(state).toMatchObject({ SPENDABLE_MODE: "ok", APP_ORIGIN: "wrong", DATABASE_URL: "wrong", VIBED_API_KEY: "wrong", CRON_SECRET: "wrong", SUPABASE_URL: "missing", VIBED_WEBHOOK_SECRET: "missing", CCTP_SPEED: "skipped" });
    expect(JSON.stringify(report)).not.toMatch(/hunter2|very_secret|short"/);
  });
  it("explains settings that can’t work together, without their values", async () => {
    const report = await checkServices({ SPENDABLE_MODE: "integration", APP_ORIGIN: "https://x.app", DATABASE_URL: "postgresql://user:hunter2@db" });
    expect(report[0]).toMatchObject({ state: "wrong", note: expect.stringContaining("SUPABASE_URL") });
    expect(JSON.stringify(report)).not.toContain("hunter2");
  });
  it("expects the newest migration, and can undo it", () => {
    const newest = readdirSync("supabase/migrations").sort().at(-1)!;
    expect(read(`supabase/migrations/${newest}`)).toContain(`values (${SCHEMA_VERSION})`);
    expect(readdirSync("supabase/down")).toContain(newest);
  });
  it("marks no setting as public", () => {
    expect(read(".env.example") + read("src/config/env.ts")).not.toMatch(/^\s*NEXT_PUBLIC_/m);
  });
});
