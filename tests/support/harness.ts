import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { getAddressDecoder } from "@solana/kit";
import { bytesToHex, type Address, type Hex } from "viem";
import type { Person } from "../../src/server/session";
import { startPostgres } from "./postgres";
import { leadAccount, startProviders } from "./stack";

export const WEBHOOK_SECRET = "local-webhook-secret";

/** Boots everything, then loads the server modules against it. */
export async function boot(offset: number) {
  const dir = path.join(tmpdir(), "spendable-tests");
  mkdirSync(dir, { recursive: true, mode: 0o777 });
  const pg = await startPostgres({ port: 55_000 + offset, dir, persistent: false });
  const stack = await startProviders({ ports: { anvil: 18_500 + offset, iris: 18_600 + offset, solana: 18_700 + offset, vibed: 18_800 + offset * 2 } });
  Object.assign(process.env, stack.env, { DATABASE_URL: pg.url, APP_ORIGIN: "http://localhost:3000", VIBED_WEBHOOK_SECRET: WEBHOOK_SECRET, CRON_SECRET: "cron-secret" });
  const [db, paydays, claims, payouts, cards, webhooks, impact] = await Promise.all([
    import("../../src/server/db"), import("../../src/server/paydays"), import("../../src/server/claims"), import("../../src/server/payouts"),
    import("../../src/server/cards"), import("../../src/server/webhooks"), import("../../src/server/impact"),
  ]);
  const sql = db.db();

  async function person(email: string, options: { lead?: boolean; staff?: boolean } = {}): Promise<Person> {
    const id = randomUUID();
    await sql`insert into auth.users (id, email) values (${id}, ${email})`;
    await sql`insert into public.profiles (id, is_staff) values (${id}, ${options.staff ?? false})`;
    if (options.lead) await sql`insert into public.tester_access (email, is_staff) values (${email}, ${options.staff ?? false})`;
    return { id, email, isStaff: options.staff ?? false, canLead: options.lead ?? false };
  }

  async function mine(blocks: number) {
    await stack.test.mine({ blocks });
  }

  return {
    pg, stack, sql, db, paydays, claims, payouts, cards, webhooks, impact, person, mine,
    async stop() {
      await sql.end({ timeout: 2 });
      await stack.stop();
      await pg.stop();
    },
  };
}
export type Harness = Awaited<ReturnType<typeof boot>>;

export type TestWallet = { chain: "base" | "solana"; address: string; sign(message: string): Promise<Hex> };

export function baseWallet(key: Hex = generatePrivateKey()): TestWallet {
  const account = privateKeyToAccount(key);
  return { chain: "base", address: account.address, sign: (message) => account.signMessage({ message }) };
}
export function solanaWallet(): TestWallet {
  const { publicKey, privateKey }: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync("ed25519");
  const raw = new Uint8Array(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  return {
    chain: "solana",
    address: getAddressDecoder().decode(raw),
    sign: async (message) => bytesToHex(new Uint8Array(sign(null, Buffer.from(message), privateKey))),
  };
}

let counter = 0;
/** A payday with one person per entry, everyone invited. */
export async function makePayday(h: Harness, lead: Person, people: { name: string; amount: string }[]) {
  counter += 1;
  const emails = people.map((p) => `${p.name.toLowerCase()}-${counter}-${randomUUID().slice(0, 6)}@example.com`);
  const total = people.reduce((sum, p) => sum + Number(p.amount), 0);
  const { id } = await h.paydays.createPayday(lead, {
    title: "Website redesign", sourceAddress: leadAccount.address, total: String(total), mode: "fixed", confirmRounding: false,
    people: people.map((p, i) => ({ name: p.name, email: emails[i]!, amount: p.amount })),
  });
  const payday = await h.paydays.getPaydayForLead(lead, id);
  return Promise.all(
    payday.people.map(async (row, i) => {
      const { url } = await h.paydays.issueInvite(lead, id, row.id);
      return { paydayId: id, allocationId: row.id, email: emails[i]!, token: url.split("/claim/")[1]!, person: await h.person(emails[i]!) };
    }),
  );
}
export type Guest = Awaited<ReturnType<typeof makePayday>>[number];

/** Opens, binds, chooses, proves and agrees, using the real signature checks. */
export async function accept(h: Harness, guest: Guest, wallet: TestWallet) {
  const { inviteId } = await h.claims.openInvite(guest.token);
  await h.claims.bindInvite(guest.person, inviteId);
  await h.claims.chooseNetwork(guest.person, guest.allocationId, wallet.chain);
  const { challengeId, message } = await h.claims.createChallenge(guest.person, guest.allocationId, wallet.address);
  await h.claims.proveWallet(guest.person, guest.allocationId, { challengeId, signature: await wallet.sign(message) });
  await agreeNow(h, guest);
}
export async function agreeNow(h: Harness, guest: Guest) {
  const costs = await h.claims.compareCosts(guest.person, guest.allocationId);
  const claim = await h.claims.getClaim(guest.person, guest.allocationId);
  const minNet = claim.chain === "solana" ? (costs.solana.available ? costs.solana.minNet : 0n) : costs.base.minNet;
  await h.claims.agree(guest.person, guest.allocationId, { revision: claim.revision, minNet: minNet.toString(), usageConsent: false, firstTimeSolana: null });
}
export async function lockAll(h: Harness, lead: Person, paydayId: string) {
  const review = await h.payouts.reviewPayday(lead, paydayId);
  const items = review.items.flatMap((i) => (i.ready ? [{ allocationId: i.allocationId, revision: i.revision, quoteId: i.quoteId }] : []));
  if (items.length > 0) await h.payouts.lockPayments(lead, paydayId, { items });
  return review;
}
/** What the lead’s wallet does when it signs. */
export async function send(h: Harness, call: { to: Address; data: Hex }): Promise<Hex> {
  const hash = await h.stack.wallet.sendTransaction({ to: call.to, data: call.data });
  await h.stack.reader.waitForTransactionReceipt({ hash });
  return hash;
}
export async function approveIfNeeded(h: Harness, lead: Person, paydayId: string) {
  const approval = await h.payouts.prepareApproval(lead, paydayId);
  if (approval.needed) await send(h, approval.call);
  return approval;
}
/** Prepare, open the wallet, sign, report. */
export async function pay(h: Harness, lead: Person, guest: Guest) {
  const prepared = await h.payouts.preparePayment(lead, guest.paydayId, guest.allocationId);
  await h.payouts.markSignatureRequested(lead, prepared.attemptId);
  const hash = await send(h, prepared.call);
  await h.payouts.submitHash(lead, prepared.attemptId, hash);
  return { ...prepared, hash };
}
export const usdcOf = (h: Harness, address: string) =>
  h.stack.reader.readContract({
    address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", functionName: "balanceOf", args: [address as Address],
    abi: [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const,
  });
