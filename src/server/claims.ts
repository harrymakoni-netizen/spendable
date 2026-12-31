import "server-only";
import { randomBytes } from "node:crypto";
import { hexToBytes, isHex, type Address as EvmAddress, type Hex } from "viem";
import { z } from "zod";
import { env } from "@/config/env";
import { NETWORKS, type Chain } from "@/config/networks";
import { paymentStatus, type AttemptState, type PaymentStatus } from "@/domain/status";
import { parseBaseAddress } from "@/providers/base";
import { parseSolanaAddress, verifySolanaSignature } from "@/providers/solana";
import { hashSecret, looksLikeSecret } from "./crypto";
import { asUser, db, transaction, type Tx } from "./db";
import { AppError, notFound } from "./errors";
import { providers } from "./providers";
import { createQuote, feeCap } from "./quotes";
import type { Person } from "./session";
import { timelinesFor } from "./timeline";
import type { TimelineEntry } from "@/domain/timeline";

/* ---------- opening a link ---------- */

/** Turns a link into a short browser session. Called by a button press, so link previews never use it up. */
export async function openInvite(token: string): Promise<{ inviteId: string }> {
  const dead = () => new AppError(410, "LINK_DEAD", "This link has expired or was replaced. Ask the person who sent it for a new one.");
  if (!looksLikeSecret(token)) throw dead();
  return transaction(async (tx) => {
    const [invite] = await tx<{ id: string; allocation_id: string }[]>`
      update public.invites set opened_at = coalesce(opened_at, now())
      where token_hash = ${hashSecret(token)} and revoked_at is null and (expires_at > now() or claimed_at is not null)
      returning id, allocation_id`;
    if (!invite) throw dead();
    await tx`
      insert into public.usage_events (allocation_id, name, environment)
      values (${invite.allocation_id}, 'invite_opened', ${env().environment}) on conflict do nothing`;
    return { inviteId: invite.id };
  });
}

/** What someone may see before proving who they are: nothing about money or names. */
export async function inviteHint(inviteId: string): Promise<{ emailHint: string } | null> {
  const [row] = await db()<{ email: string }[]>`
    select a.email from public.invites i join public.allocations a on a.id = i.allocation_id
    where i.id = ${inviteId} and i.revoked_at is null`;
  if (!row) return null;
  const [user = "", domain = ""] = row.email.split("@");
  return { emailHint: `${user.slice(0, 1)}•••@${domain.slice(0, 1)}•••` };
}

/** False once this person has claimed it, so going back to the list doesn’t bounce them into one payment. */
export async function needsClaiming(inviteId: string, person: Person): Promise<boolean> {
  const [row] = await db()`select 1 from public.invites where id = ${inviteId} and claimed_by = ${person.id} and revoked_at is null`;
  return !row;
}

/** Ties the invitation to the signed-in person. Only the invited email can do this, once. */
export async function bindInvite(person: Person, inviteId: string): Promise<{ allocationId: string }> {
  return transaction(async (tx) => {
    const [row] = await tx<{ allocation_id: string; email: string; recipient_id: string | null; claimed_by: string | null; dead: boolean }[]>`
      select i.allocation_id, a.email, a.recipient_id, i.claimed_by,
             i.revoked_at is not null or (i.expires_at <= now() and i.claimed_at is null) as dead
      from public.invites i join public.allocations a on a.id = i.allocation_id
      where i.id = ${inviteId} for update`;
    if (!row || row.dead) throw new AppError(410, "LINK_DEAD", "This link has expired or was replaced. Ask the person who sent it for a new one.");
    if (row.email !== person.email) {
      throw new AppError(403, "WRONG_PERSON", "This invitation is for a different email address. Sign in with the address it was sent to.");
    }
    if ((row.recipient_id && row.recipient_id !== person.id) || (row.claimed_by && row.claimed_by !== person.id)) {
      throw new AppError(409, "ALREADY_CLAIMED", "This invitation has already been claimed.");
    }
    await tx`update public.invites set claimed_by = ${person.id}, claimed_at = coalesce(claimed_at, now()) where id = ${inviteId}`;
    await tx`update public.allocations set recipient_id = ${person.id} where id = ${row.allocation_id}`;
    return { allocationId: row.allocation_id };
  });
}

/* ---------- the recipient’s own payment ---------- */

type AllocationRow = {
  id: string; distribution_id: string; display_name: string; gross_micro: string; revision: number; chain: Chain | null;
  destination_address: string | null; wallet_proof_id: string | null; agreed_revision: number | null; agreed_min_net_micro: string | null;
  attention: string | null; locked_at: Date | null; received_at: Date | null; received_net_micro: string | null;
};

export type Claim = {
  id: string;
  title: string;
  name: string;
  environment: "testnet" | "local_stack";
  gross: string;
  revision: number;
  chain: Chain | null;
  destination: string | null;
  walletVerified: boolean;
  agreed: { minNet: string } | null;
  locked: boolean;
  attention: string | null;
  status: PaymentStatus;
  attempt: { state: AttemptState; sourceTx: string | null; destinationTx: string | null; forwardState: string | null } | null;
  timeline: TimelineEntry[];
  receivedNet: string | null;
  usageConsent: boolean;
};

export async function listClaims(person: Person): Promise<{ id: string; gross: string; received: boolean }[]> {
  return asUser(person.id, async (tx) => {
    const rows = await tx<{ id: string; gross_micro: string; received: boolean }[]>`
      select id, gross_micro, received_at is not null as received from public.allocations
      where recipient_id = ${person.id} order by created_at desc limit 20`;
    return rows.map((r) => ({ id: r.id, gross: r.gross_micro, received: r.received }));
  });
}

export async function getClaim(person: Person, allocationId: string): Promise<Claim> {
  const { row, attempt, consent } = await asUser(person.id, async (tx) => {
    const [found] = await tx<AllocationRow[]>`
      select * from public.allocations where id = ${allocationId} and recipient_id = ${person.id}`;
    if (!found) throw notFound();
    const [latest] = await tx<{ state: AttemptState; source_tx_hash: string | null; destination_tx: string | null; forward_state: string | null }[]>`
      select state, source_tx_hash, destination_tx, forward_state from public.payout_attempts
      where allocation_id = ${allocationId} order by created_at desc limit 1`;
    const [profile] = await tx<{ usage_consent: boolean }[]>`select usage_consent from public.profiles where id = ${person.id}`;
    return { row: found, attempt: latest ?? null, consent: profile?.usage_consent ?? false };
  });
  // Recipients can’t read the payday itself. They get its title and nothing about the total or other people.
  const [payday] = await db()<{ title: string; environment: "testnet" | "local_stack" }[]>`
    select title, environment from public.distributions where id = ${row.distribution_id}`;
  return {
    id: row.id,
    title: payday!.title,
    environment: payday!.environment,
    name: row.display_name,
    gross: row.gross_micro,
    revision: row.revision,
    chain: row.chain,
    destination: row.destination_address,
    walletVerified: row.wallet_proof_id !== null,
    agreed: row.agreed_revision === row.revision && row.agreed_min_net_micro ? { minNet: row.agreed_min_net_micro } : null,
    locked: row.locked_at !== null,
    attention: row.attention,
    status: paymentStatus({
      received: row.received_at !== null,
      attention: row.attention,
      attemptState: attempt?.state ?? null,
      locked: row.locked_at !== null,
      agreedCurrent: row.agreed_revision === row.revision,
      hasChoice: row.chain !== null,
      invite: { expired: false, opened: true, claimed: true },
    }),
    attempt: attempt && {
      state: attempt.state,
      sourceTx: attempt.source_tx_hash,
      destinationTx: attempt.destination_tx,
      forwardState: attempt.forward_state,
    },
    timeline: (await timelinesFor([row.id]))[row.id] ?? [],
    receivedNet: row.received_net_micro,
    usageConsent: consent,
  };
}

async function ownAllocation(tx: Tx, person: Person, allocationId: string): Promise<AllocationRow> {
  const [row] = await tx<AllocationRow[]>`
    select * from public.allocations where id = ${allocationId} and recipient_id = ${person.id} for update`;
  if (!row) throw notFound();
  return row;
}

function assertOpen(row: AllocationRow) {
  if (row.received_at) throw new AppError(409, "RECEIVED", "This payment has already arrived.");
  if (row.locked_at) throw new AppError(409, "LOCKED", "The sender is making this payment now, so it can’t be changed.");
}

export async function chooseNetwork(person: Person, allocationId: string, chain: Chain): Promise<void> {
  await transaction(async (tx) => {
    const row = await ownAllocation(tx, person, allocationId);
    assertOpen(row);
    if (row.chain === chain) return;
    await tx`
      update public.allocations set chain = ${chain}, chosen_at = now(), revision = revision + 1, destination_address = null,
        wallet_proof_id = null, agreed_revision = null, agreed_at = null, agreed_min_net_micro = null, agreed_max_fee_micro = null,
        attention = null
      where id = ${allocationId}`;
    await tx`
      insert into public.usage_events (user_id, allocation_id, name, environment)
      values (${person.id}, ${allocationId}, 'choice_saved', ${env().environment}) on conflict do nothing`;
  });
}

/* ---------- wallet proof ---------- */

const CHALLENGE_MINUTES = 10;

export async function createChallenge(person: Person, allocationId: string, rawAddress: string) {
  return transaction(async (tx) => {
    const row = await ownAllocation(tx, person, allocationId);
    assertOpen(row);
    if (!row.chain) throw new AppError(409, "CHOOSE_FIRST", "Choose a network first.");
    let address: string;
    try {
      address = row.chain === "base" ? parseBaseAddress(rawAddress) : parseSolanaAddress(rawAddress);
    } catch (error) {
      throw new AppError(422, "BAD_ADDRESS", (error as Error).message);
    }
    const nonce = randomBytes(16).toString("hex");
    const expires = new Date(Date.now() + CHALLENGE_MINUTES * 60_000);
    const [invite] = await tx<{ id: string }[]>`select id from public.invites where allocation_id = ${allocationId} and revoked_at is null`;
    if (!invite) throw new AppError(410, "LINK_DEAD", "This invitation was cancelled. Ask the sender for a new one.");
    const message = [
      `${new URL(env().APP_ORIGIN).host} asks you to confirm this wallet.`,
      "",
      "Signing is free. It doesn’t move money or give anyone access to your wallet.",
      "",
      `Network: ${NETWORKS[row.chain].testnetLabel}`,
      `Wallet: ${address}`,
      `Invitation: ${invite.id}`,
      `Code: ${nonce}`,
      `Expires: ${expires.toISOString()}`,
    ].join("\n");
    const [challenge] = await tx<{ id: string }[]>`
      insert into public.wallet_challenges (allocation_id, user_id, chain, address, nonce, message, expires_at)
      values (${allocationId}, ${person.id}, ${row.chain}, ${address}, ${nonce}, ${message}, ${expires}) returning id`;
    return { challengeId: challenge!.id, message };
  });
}

export const Proof = z.object({ challengeId: z.uuid(), signature: z.string().max(4_000) }).strict();

export async function proveWallet(person: Person, allocationId: string, input: z.infer<typeof Proof>): Promise<void> {
  // Spend the challenge first, on its own, so a signature can be tried exactly once.
  const [challenge] = await db()<{ id: string; chain: Chain; address: string; message: string }[]>`
    update public.wallet_challenges set consumed_at = now()
    where id = ${input.challengeId} and allocation_id = ${allocationId} and user_id = ${person.id}
      and consumed_at is null and expires_at > now()
    returning id, chain, address, message`;
  if (!challenge) throw new AppError(409, "CHALLENGE_USED", "That wallet check expired. Start it again.");

  const signature = input.signature;
  const valid = isHex(signature)
    ? challenge.chain === "base"
      ? await providers().base.client.verifyMessage({
          address: challenge.address as EvmAddress,
          message: challenge.message,
          signature: signature as Hex,
        })
      : verifySolanaSignature(parseSolanaAddress(challenge.address), challenge.message, hexToBytes(signature as Hex))
    : false;
  if (!valid) throw new AppError(422, "BAD_SIGNATURE", "That signature doesn’t match the wallet. Check which account is selected and try again.");

  await transaction(async (tx) => {
    const row = await ownAllocation(tx, person, allocationId);
    assertOpen(row);
    if (row.chain !== challenge.chain) throw new AppError(409, "CHANGED", "The network changed while you were signing. Confirm the wallet again.");
    const [proof] = await tx<{ id: string }[]>`
      insert into public.wallet_proofs (challenge_id, allocation_id, user_id, chain, address)
      values (${challenge.id}, ${allocationId}, ${person.id}, ${challenge.chain}, ${challenge.address}) returning id`;
    const moved = row.destination_address !== challenge.address;
    await tx`
      update public.allocations set destination_address = ${challenge.address}, wallet_proof_id = ${proof!.id},
        revision = revision + ${moved ? 1 : 0},
        agreed_revision = case when ${moved} then null else agreed_revision end,
        agreed_at = case when ${moved} then null else agreed_at end,
        agreed_min_net_micro = case when ${moved} then null else agreed_min_net_micro end,
        agreed_max_fee_micro = case when ${moved} then null else agreed_max_fee_micro end
      where id = ${allocationId}`;
    await tx`
      insert into public.usage_events (user_id, allocation_id, name, environment)
      values (${person.id}, ${allocationId}, 'wallet_verified', ${env().environment}) on conflict do nothing`;
  });
}

/* ---------- costs and consent ---------- */

/** Live transfer cost on both networks, worked out the same way, whichever is chosen. */
export async function compareCosts(person: Person, allocationId: string) {
  const [row] = await asUser(person.id, (tx) => tx<AllocationRow[]>`
    select * from public.allocations where id = ${allocationId} and recipient_id = ${person.id}`);
  if (!row) throw notFound();
  const gross = BigInt(row.gross_micro);
  let needsAccount = true;
  if (row.chain === "solana" && row.destination_address && row.wallet_proof_id) {
    needsAccount = !(await providers().solana.getUsdcAccount(parseSolanaAddress(row.destination_address))).exists;
  }
  const solana = await providers()
    .circle.getFees(gross, needsAccount)
    .then((fees) => {
      const cap = feeCap(fees.maxFee);
      return cap >= gross
        ? { available: false as const, reason: "The delivery fee is more than this payment." }
        : { available: true as const, estimatedFee: fees.maxFee, feeCap: cap, minNet: gross - cap, estimatedNet: gross - fees.maxFee, needsAccount };
    })
    .catch(() => ({ available: false as const, reason: "Circle’s live fee isn’t available right now. Try again in a minute." }));
  const cardPricing = await providers().vibed.getPricing().catch(() => null);
  return { gross, base: { available: true as const, estimatedFee: 0n, feeCap: 0n, minNet: gross, estimatedNet: gross }, solana, cardPricing };
}

export const Agreement = z
  .object({ revision: z.number().int(), minNet: z.string().regex(/^\d{1,20}$/), usageConsent: z.boolean().default(false), firstTimeSolana: z.boolean().nullable().default(null) })
  .strict();

/** Records exactly what was agreed: this amount, this wallet, and no less than this net. */
export async function agree(person: Person, allocationId: string, input: z.infer<typeof Agreement>): Promise<void> {
  const claim = await getClaim(person, allocationId);
  if (!claim.walletVerified || !claim.chain || !claim.destination) {
    throw new AppError(409, "WALLET_FIRST", "Confirm your wallet before agreeing.");
  }
  const quote = await createQuote(allocationId);
  const cap = claim.chain === "solana" ? feeCap(quote.maxFee) : 0n;
  const minNet = BigInt(claim.gross) - cap;
  if (minNet < BigInt(input.minNet)) {
    throw new AppError(409, "FEE_MOVED", "The delivery fee went up while you were reading. Check the new amount and agree again.");
  }
  await transaction(async (tx) => {
    const row = await ownAllocation(tx, person, allocationId);
    assertOpen(row);
    if (row.revision !== input.revision || row.wallet_proof_id === null) {
      throw new AppError(409, "CHANGED", "This payment changed while you were reading. Check it again before agreeing.");
    }
    await tx`
      update public.allocations set agreed_revision = revision, agreed_at = now(), attention = null,
        agreed_min_net_micro = ${input.minNet}, agreed_max_fee_micro = ${(BigInt(row.gross_micro) - BigInt(input.minNet)).toString()}
      where id = ${allocationId}`;
    await tx`
      update public.profiles set usage_consent = ${input.usageConsent},
        usage_consent_at = case when ${input.usageConsent} then now() end,
        says_first_time_solana = coalesce(${input.firstTimeSolana}, says_first_time_solana)
      where id = ${person.id}`;
    await tx`
      insert into public.usage_events (user_id, allocation_id, name, environment)
      values (${person.id}, ${allocationId}, 'terms_agreed', ${env().environment}) on conflict do nothing`;
  });
}
