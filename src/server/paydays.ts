import "server-only";
import { z } from "zod";
import { env } from "@/config/env";
import { formatUsdc, parsePositiveUsdc } from "@/domain/money";
import { assertExactSplit, findDuplicateEmails, MAX_RECIPIENTS, normalizeEmail, splitByBps } from "@/domain/split";
import { paymentStatus, type AttemptState, type PaymentStatus } from "@/domain/status";
import { parseBaseAddress } from "@/providers/base";
import { hashSecret, newSecret } from "./crypto";
import { asUser, db, transaction, type Tx } from "./db";
import { AppError, notFound } from "./errors";
import type { Person } from "./session";
import { timelinesFor } from "./timeline";
import type { TimelineEntry } from "@/domain/timeline";

const Name = z.string().trim().min(1).max(60);
export const CreatePayday = z
  .object({
    title: z.string().trim().min(1).max(80),
    sourceAddress: z.string().max(60),
    total: z.string().max(30),
    mode: z.enum(["percent", "fixed"]),
    confirmRounding: z.boolean().default(false),
    people: z
      .array(z.object({ name: Name, email: z.email().max(200), bps: z.number().int().optional(), amount: z.string().max(30).optional() }))
      .min(1)
      .max(MAX_RECIPIENTS),
  })
  .strict();

export async function createPayday(person: Person, input: z.infer<typeof CreatePayday>): Promise<{ id: string }> {
  const total = parsePositiveUsdc(input.total);
  let source: string;
  try {
    source = parseBaseAddress(input.sourceAddress);
  } catch (error) {
    throw new AppError(422, "BAD_ADDRESS", (error as Error).message);
  }
  const people = input.people.map((p) => ({ ...p, email: normalizeEmail(p.email) }));
  const duplicates = findDuplicateEmails(people.map((p) => p.email));
  if (duplicates.length > 0) {
    throw new AppError(422, "DUPLICATE_PERSON", "The same email is on this payday twice. Combine those shares or use another email.");
  }
  let amounts: bigint[];
  let hasRounding = false;
  if (input.mode === "percent") {
    const split = splitByBps(total, people.map((p) => p.bps ?? 0));
    amounts = split.amounts;
    hasRounding = split.hasRounding;
    if (hasRounding && !input.confirmRounding) {
      throw new AppError(422, "CONFIRM_ROUNDING", "These percentages don’t divide evenly. Check the rounded amounts and confirm them.");
    }
  } else {
    amounts = people.map((p) => parsePositiveUsdc(p.amount ?? ""));
    assertExactSplit(total, amounts);
  }

  return transaction(async (tx) => {
    const [team] = await tx<{ id: string }[]>`
      select team_id as id from public.team_members where user_id = ${person.id} order by team_id limit 1`;
    let teamId = team?.id;
    if (!teamId) {
      const [created] = await tx<{ id: string }[]>`insert into public.teams (name) values ('My team') returning id`;
      teamId = created!.id;
      await tx`insert into public.team_members (team_id, user_id) values (${teamId}, ${person.id})`;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into public.distributions (team_id, title, total_micro, source_address, environment, is_test, rounding_confirmed, created_by)
      values (${teamId}, ${input.title}, ${total.toString()}, ${source}, ${env().environment}, ${person.isStaff}, ${hasRounding}, ${person.id})
      returning id`;
    for (const [position, p] of people.entries()) {
      await tx`
        insert into public.allocations (distribution_id, position, display_name, email, gross_micro, share_bps)
        values (${row!.id}, ${position}, ${p.name}, ${p.email}, ${amounts[position]!.toString()}, ${input.mode === "percent" ? p.bps! : null})`;
    }
    return { id: row!.id };
  });
}

/** Locks the payday row and proves this person leads it. Call first in every change. */
export async function leadGuard(tx: Tx, person: Person, distributionId: string) {
  const [row] = await tx<{ id: string; title: string; total_micro: string; source_address: string; environment: string }[]>`
    select d.id, d.title, d.total_micro, d.source_address, d.environment
    from public.distributions d
    join public.team_members m on m.team_id = d.team_id and m.user_id = ${person.id}
    where d.id = ${distributionId}
    for update of d`;
  if (!row) throw notFound();
  return row;
}

const INVITE_DAYS = 7;

/** Makes a fresh private link and turns off any earlier one. The link is shown once. */
export async function issueInvite(person: Person, distributionId: string, allocationId: string) {
  const secret = newSecret();
  await transaction(async (tx) => {
    await leadGuard(tx, person, distributionId);
    const [allocation] = await tx<{ id: string; recipient_id: string | null; locked_at: Date | null; received_at: Date | null }[]>`
      select id, recipient_id, locked_at, received_at from public.allocations
      where id = ${allocationId} and distribution_id = ${distributionId} for update`;
    if (!allocation) throw notFound();
    if (allocation.received_at || allocation.locked_at) {
      throw new AppError(409, "LOCKED", "This payment is already being made, so its link can’t change.");
    }
    await tx`update public.invites set revoked_at = now() where allocation_id = ${allocationId} and revoked_at is null`;
    await tx`delete from public.invite_sessions s using public.invites i where s.invite_id = i.id and i.allocation_id = ${allocationId}`;
    await tx`
      insert into public.invites (allocation_id, token_hash, expires_at)
      values (${allocationId}, ${hashSecret(secret)}, now() + make_interval(days => ${INVITE_DAYS}))`;
  });
  return { url: `${new URL(env().APP_ORIGIN).origin}/claim/${secret}`, expiresInDays: INVITE_DAYS };
}

/** Cancels a link and everything the person had agreed to through it. */
export async function revokeInvite(person: Person, distributionId: string, allocationId: string): Promise<void> {
  await transaction(async (tx) => {
    await leadGuard(tx, person, distributionId);
    const rows = await tx`
      update public.allocations set recipient_id = null, chain = null, chosen_at = null, destination_address = null,
        wallet_proof_id = null, agreed_revision = null, agreed_at = null, agreed_min_net_micro = null,
        agreed_max_fee_micro = null, attention = null, revision = revision + 1
      where id = ${allocationId} and distribution_id = ${distributionId} and locked_at is null and received_at is null
      returning id`;
    if (rows.length === 0) throw new AppError(409, "LOCKED", "This payment is already being made, so its link can’t be cancelled.");
    await tx`update public.invites set revoked_at = now() where allocation_id = ${allocationId} and revoked_at is null`;
    await tx`delete from public.invite_sessions s using public.invites i where s.invite_id = i.id and i.allocation_id = ${allocationId}`;
  });
}

export const EditAmounts = z.object({ amounts: z.record(z.uuid(), z.string().max(30)) }).strict();

/** Changes amounts before payment. Anyone whose amount moves has to agree again. */
export async function editAmounts(person: Person, distributionId: string, input: z.infer<typeof EditAmounts>) {
  return transaction(async (tx) => {
    const payday = await leadGuard(tx, person, distributionId);
    const rows = await tx<{ id: string; gross_micro: string; locked_at: Date | null; received_at: Date | null }[]>`
      select id, gross_micro, locked_at, received_at from public.allocations
      where distribution_id = ${distributionId} order by position for update`;
    const next = rows.map((row) => {
      const text = input.amounts[row.id];
      const amount = text === undefined ? BigInt(row.gross_micro) : parsePositiveUsdc(text);
      const changed = amount !== BigInt(row.gross_micro);
      if (changed && (row.locked_at || row.received_at)) {
        throw new AppError(409, "LOCKED", "One of those payments is already being made, so its amount can’t change.");
      }
      return { id: row.id, amount, changed };
    });
    assertExactSplit(BigInt(payday.total_micro), next.map((n) => n.amount));
    let changed = 0;
    for (const row of next) {
      if (!row.changed) continue;
      changed += 1;
      await tx`
        update public.allocations set gross_micro = ${row.amount.toString()}, share_bps = null, revision = revision + 1,
          agreed_revision = null, agreed_at = null, agreed_min_net_micro = null, agreed_max_fee_micro = null,
          attention = case when agreed_revision is not null then 'The amount changed. They need to agree to it again.' else attention end
        where id = ${row.id}`;
    }
    return { changed };
  });
}

export type LeadRow = {
  id: string;
  name: string;
  email: string;
  gross: string;
  shareBps: number | null;
  chain: "base" | "solana" | null;
  destination: string | null;
  status: PaymentStatus;
  attention: string | null;
  locked: boolean;
  received: { net: string } | null;
  timeline: TimelineEntry[];
  attempt: {
    id: string;
    state: AttemptState;
    sourceTx: string | null;
    destinationTx: string | null;
    forwardState: string | null;
    lastError: string | null;
    maxFee: string;
  } | null;
};

export type LeadPayday = {
  id: string;
  title: string;
  total: string;
  source: string;
  environment: "testnet" | "local_stack";
  people: LeadRow[];
};

/** Everything a lead may see, read under their own row security. */
export async function getPaydayForLead(person: Person, distributionId: string): Promise<LeadPayday> {
  return asUser(person.id, async (tx) => {
    const [payday] = await tx<{ id: string; title: string; total_micro: string; source_address: string; environment: "testnet" | "local_stack" }[]>`
      select id, title, total_micro, source_address, environment from public.distributions where id = ${distributionId}`;
    if (!payday) throw notFound();
    const rows = await tx<
      {
        id: string; display_name: string; email: string; gross_micro: string; share_bps: number | null;
        chain: "base" | "solana" | null; destination_address: string | null; revision: number; agreed_revision: number | null;
        attention: string | null; locked_at: Date | null; received_at: Date | null; received_net_micro: string | null;
        invite_expired: boolean | null; invite_opened: boolean | null; invite_claimed: boolean | null;
        attempt_id: string | null; state: AttemptState | null; source_tx_hash: string | null; destination_tx: string | null;
        forward_state: string | null; last_error: string | null; max_fee_micro: string | null;
      }[]
    >`
      select a.id, a.display_name, a.email, a.gross_micro, a.share_bps, a.chain, a.revision, a.agreed_revision,
        case when a.wallet_proof_id is not null then a.destination_address end as destination_address,
        a.attention, a.locked_at, a.received_at, a.received_net_micro,
        i.expires_at <= now() as invite_expired, i.opened_at is not null as invite_opened, i.claimed_at is not null as invite_claimed,
        p.id as attempt_id, p.state, p.source_tx_hash, p.destination_tx, p.forward_state, p.last_error, q.max_fee_micro
      from public.allocations a
      left join lateral (
        select expires_at, opened_at, claimed_at from public.invites where allocation_id = a.id and revoked_at is null limit 1
      ) i on true
      left join lateral (
        select * from public.payout_attempts where allocation_id = a.id order by created_at desc limit 1
      ) p on true
      left join public.quotes q on q.id = p.quote_id
      where a.distribution_id = ${distributionId}
      order by a.position`;
    const timelines = await timelinesFor(rows.map((r) => r.id));
    return {
      id: payday.id,
      title: payday.title,
      total: payday.total_micro,
      source: payday.source_address,
      environment: payday.environment,
      people: rows.map((r) => ({
        id: r.id,
        name: r.display_name,
        email: r.email,
        gross: r.gross_micro,
        shareBps: r.share_bps,
        chain: r.chain,
        destination: r.destination_address,
        attention: r.attention,
        locked: r.locked_at !== null,
        received: r.received_at ? { net: r.received_net_micro ?? "0" } : null,
        timeline: timelines[r.id] ?? [],
        status: paymentStatus({
          received: r.received_at !== null,
          attention: r.attention,
          attemptState: r.state,
          locked: r.locked_at !== null,
          agreedCurrent: r.agreed_revision === r.revision,
          hasChoice: r.chain !== null,
          invite: r.invite_expired === null ? null : { expired: r.invite_expired, opened: r.invite_opened!, claimed: r.invite_claimed! },
        }),
        attempt: r.attempt_id
          ? {
              id: r.attempt_id,
              state: r.state!,
              sourceTx: r.source_tx_hash,
              destinationTx: r.destination_tx,
              forwardState: r.forward_state,
              lastError: r.last_error,
              maxFee: r.max_fee_micro ?? "0",
            }
          : null,
      })),
    };
  });
}

export async function listPaydays(person: Person) {
  return asUser(person.id, async (tx) => {
    const paydays = await tx<{ id: string; title: string; total_micro: string; created_at: Date; people: number; received: number }[]>`
      select d.id, d.title, d.total_micro, d.created_at, count(a.id)::int as people, count(a.received_at)::int as received
      from public.distributions d join public.allocations a on a.distribution_id = d.id
      where d.archived_at is null
      group by d.id order by d.created_at desc limit 20`;
    const templates = await tx<{ id: string; name: string; shares: { name: string; bps: number }[] }[]>`
      select id, name, shares from public.payday_templates order by created_at desc limit 10`;
    return { paydays: paydays.map((p) => ({ ...p, created_at: p.created_at.toISOString() })), templates: [...templates] };
  });
}

/** Keeps names and percentages. Emails, wallets, links and amounts are left out. */
export async function saveTemplate(person: Person, distributionId: string, name: string): Promise<void> {
  await transaction(async (tx) => {
    const payday = await leadGuard(tx, person, distributionId);
    const rows = await tx<{ display_name: string; gross_micro: string; share_bps: number | null }[]>`
      select display_name, gross_micro, share_bps from public.allocations where distribution_id = ${distributionId} order by position`;
    const total = BigInt(payday.total_micro);
    const parts = rows.map((r) => ({ name: r.display_name, bps: r.share_bps ?? Number((BigInt(r.gross_micro) * 10_000n) / total) }));
    const drift = 10_000 - parts.reduce((a, p) => a + p.bps, 0);
    parts[0]!.bps += drift;
    if (parts.some((p) => p.bps < 1)) throw new AppError(422, "TOO_SMALL", "One of these shares is too small to save as a percentage.");
    await tx`
      insert into public.payday_templates (team_id, name, shares)
      select team_id, ${name}, ${tx.json(parts)} from public.distributions where id = ${distributionId}`;
  });
}

/** Removes a payday and its people. Refused while money might be moving. */
export async function deletePayday(person: Person, distributionId: string): Promise<void> {
  await transaction(async (tx) => {
    await leadGuard(tx, person, distributionId);
    const [open] = await tx`
      select 1 from public.payout_attempts p join public.allocations a on a.id = p.allocation_id
      where a.distribution_id = ${distributionId} and p.state not in ('prepared', 'received', 'rejected', 'released', 'failed') limit 1`;
    if (open) throw new AppError(409, "IN_PROGRESS", "A payment is still on its way. Delete this payday once it has settled.");
    await tx`delete from public.distributions where id = ${distributionId}`;
  });
}

/** Private audit file. People appear as short codes; only consented recipients carry transaction references. */
export async function exportPayday(person: Person, distributionId: string) {
  await transaction((tx) => leadGuard(tx, person, distributionId));
  const rows = await db()<
    {
      code: string; gross_micro: string; chain: string | null; received_at: Date | null; received_net_micro: string | null;
      state: string | null; consent: boolean; source_tx_hash: string | null; destination_tx: string | null; environment: string;
    }[]
  >`
    select substr(encode(digest(a.id::text, 'sha256'), 'hex'), 1, 8) as code, a.gross_micro, a.chain, a.received_at, a.received_net_micro,
      p.state, coalesce(pr.usage_consent, false) as consent, d.environment,
      (select tx_hash from public.chain_receipts where attempt_id = p.id and leg = 'source') as source_tx_hash,
      (select tx_hash from public.chain_receipts where attempt_id = p.id and leg = 'destination') as destination_tx
    from public.allocations a
    join public.distributions d on d.id = a.distribution_id
    left join public.profiles pr on pr.id = a.recipient_id
    left join lateral (select * from public.payout_attempts where allocation_id = a.id order by created_at desc limit 1) p on true
    where a.distribution_id = ${distributionId} order by a.position`;
  return {
    exportedAt: new Date().toISOString(),
    environment: rows[0]?.environment ?? null,
    note: "Test networks only. Transaction references appear only once Spendable has checked them on the network, and only where the recipient agreed to share usage evidence.",
    payments: rows.map((r) => ({
      person: r.code,
      network: r.chain,
      grossUsdc: formatUsdc(BigInt(r.gross_micro)),
      netReceivedUsdc: r.received_net_micro ? formatUsdc(BigInt(r.received_net_micro)) : null,
      receivedAt: r.received_at?.toISOString() ?? null,
      state: r.state,
      sourceTransaction: r.consent ? r.source_tx_hash : null,
      destinationTransaction: r.consent ? r.destination_tx : null,
    })),
  };
}
