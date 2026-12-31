import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkServices } from "@/config/checks";
import { accept, approveIfNeeded, boot, lockAll, makePayday, pay, solanaWallet, type Harness } from "../support/harness";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

let h: Harness;
let cap: typeof import("@/server/capabilities");
beforeAll(async () => {
  h = await boot(4);
  cap = await import("@/server/capabilities");
});
afterAll(() => h.stop());
beforeEach(() => cap.forgetCapabilities());

describe("what this server can do", () => {
  it("opens payouts without cards when only the card key is missing, and the payday still completes", async () => {
    const { env } = await import("@/config/env");
    expect(await cap.capabilities()).toMatchObject({ payouts: true, cards: true, state: "open" });
    const key = env().VIBED_API_KEY;
    const { setProviders, providers } = await import("@/server/providers");
    const { createVibedProvider } = await import("@/providers/vibed");
    const normal = providers();
    Object.assign(env(), { VIBED_API_KEY: undefined });
    setProviders({ ...normal, vibed: createVibedProvider({ baseUrl: env().vibedBaseUrl, apiKey: undefined }) });
    cap.forgetCapabilities();
    try {
      expect(await cap.capabilities()).toMatchObject({ payouts: true, cards: false, state: "open" });
      const lead = await h.person("lead@example.com", { lead: true });
      const [guest] = await makePayday(h, lead, [{ name: "Maya", amount: "360" }]);
      await accept(h, guest!, solanaWallet());
      await lockAll(h, lead, guest!.paydayId);
      await approveIfNeeded(h, lead, guest!.paydayId);
      await pay(h, lead, guest!);
      await h.mine(6);
      await h.payouts.reconcilePayday(lead, guest!.paydayId, true);
      expect((await h.claims.getClaim(guest!.person, guest!.allocationId)).receivedNet).not.toBeNull();
      expect((await h.cards.getCardPage(guest!.person)).configured).toBe(false);
      await expect(h.cards.createOrder(guest!.person, { amount: "20" })).rejects.toMatchObject({ code: "CARDS_OFF" });
      expect(await h.sql`select 1 from public.card_orders where user_id = ${guest!.person.id}`).toHaveLength(0);
    } finally {
      Object.assign(env(), { VIBED_API_KEY: key });
      setProviders(normal);
    }
  });

  it("closes everything, without saying why, when the database is behind", async () => {
    await h.sql`update spendable_internal.schema_version set version = 1`;
    const seen = await cap.capabilities();
    expect(seen).toEqual({ example: true, payouts: false, cards: false, environment: "local_stack", state: "unavailable" });
    await h.sql`update spendable_internal.schema_version set version = 4`;
  });

  it("gives the full report to staff and hides it from everyone else", async () => {
    const { GET } = await import("@/app/api/diagnostics/route");
    const ask = () => GET(new Request("http://localhost:3000/api/diagnostics"), { params: Promise.resolve({}) });
    const session = await import("@/server/session");
    expect((await ask()).status).toBe(401);
    const plain = await h.person("plain@example.com", { lead: true });
    await session.startSession(plain.id, plain.email);
    expect((await ask()).status).toBe(404);
    const staff = await h.person("boss@example.com", { lead: true, staff: true });
    await session.startSession(staff.id, staff.email);
    const body = await (await ask()).text();
    expect(body).toContain("Row level security");
    expect(body).not.toMatch(/postgres:postgres|vbd_test_local|cron-secret/);
  });

  it("checks each service separately", async () => {
    const report = Object.fromEntries((await checkServices(process.env)).map((c) => [c.name, c.state]));
    expect(report).toMatchObject({ "Database connection": "ok", "Database version": "ok", "Row level security": "ok", "Base Sepolia": "ok", "Vibed prices": "ok", "Vibed webhook, received from Vibed": "failed" });
  });

  it("can undo and redo the last two migrations", async () => {
    const [evidence, closed] = ["20261231000300_evidence.sql", "20261231000400_close_defaults.sql"];
    const run = async (folder: "down" | "migrations", file: string) => h.sql.unsafe(readFileSync(`supabase/${folder}/${file}`, "utf8"));
    const columns = async () => (await h.sql`select 1 from information_schema.columns where table_schema = 'public' and column_name in ('public_proof_consent_at', 'completed_at')`).length;
    expect(await columns()).toBe(2);
    await run("down", closed);
    await run("down", evidence);
    expect(await columns()).toBe(0);
    expect((await cap.capabilities()).state).toBe("unavailable");
    await run("migrations", evidence);
    await run("migrations", closed);
    expect(await columns()).toBe(2);
    cap.forgetCapabilities();
    expect((await cap.capabilities()).state).toBe("open");
  });
});
