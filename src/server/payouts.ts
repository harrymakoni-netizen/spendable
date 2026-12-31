import "server-only";
import { isAddressEqual, type Address, type Hash, type Hex } from "viem";
import { z } from "zod";
import { env } from "@/config/env";
import { NETWORKS, type Chain } from "@/config/networks";
import { sum } from "@/domain/money";
import type { AttemptState } from "@/domain/status";
import { calls, type Expectation, type PreparedCall, type SourceReceipt } from "@/providers/base";
import { delayText, forwardingHook } from "@/providers/circle";
import { ProviderError } from "@/providers/errors";
import { addressToBytes32, parseSolanaAddress, usdcAccountFor } from "@/providers/solana";
import { asUser, db, isUniqueViolation, transaction, type Tx } from "./db";
import { AppError, notFound } from "./errors";
import { log } from "./log";
import { leadGuard } from "./paydays";
import { providers } from "./providers";
import { createQuote, type Quote } from "./quotes";
import type { Person } from "./session";

type ReadyRow = {
  id: string; display_name: string; gross_micro: string; revision: number; chain: Chain; destination_address: string;
  agreed_revision: number | null; agreed_max_fee_micro: string | null; agreed_min_net_micro: string | null;
};

async function journal(tx: Tx | ReturnType<typeof db>, operationKey: string, event: string, detail: Record<string, string | number | boolean | null> = {}) {
  await tx`insert into public.operation_journal (operation_key, event, detail) values (${operationKey}, ${event}, ${tx.json(detail)})`;
}

const OPEN_WITH_POSSIBLE_FUNDS = ["signature_requested", "submitted", "source_confirmed", "attested", "delivering", "received", "needs_attention"] as const;

/* ---------- review and lock ---------- */

/**
 * Sends someone back to agree again. Does nothing once their payment may be on its
 * way: a wallet can open while we wait for a price, and that payment stays locked.
 */
async function invalidateConsent(allocationId: string, reason: string): Promise<boolean> {
  return transaction(async (tx) => {
    await tx`select 1 from public.allocations where id = ${allocationId} for update`;
    const [busy] = await tx`
      select 1 from public.payout_attempts where allocation_id = ${allocationId} and state = any(${OPEN_WITH_POSSIBLE_FUNDS as unknown as string[]}) limit 1`;
    if (busy) return false;
    const cleared = await tx`
      update public.allocations set agreed_revision = null, agreed_at = null, agreed_min_net_micro = null, agreed_max_fee_micro = null,
        locked_at = null, locked_snapshot = null, attention = ${reason}
      where id = ${allocationId} and received_at is null returning id`;
    return cleared.length > 0;
  });
}

/** Everything the lead has to see before signing, priced now. */
export async function reviewPayday(person: Person, distributionId: string) {
  const [payday] = await asUser(person.id, (tx) => tx<{ source_address: string }[]>`
    select source_address from public.distributions where id = ${distributionId}`);
  if (!payday) throw notFound();
  const rows = await asUser(person.id, (tx) => tx<ReadyRow[]>`
    select a.* from public.allocations a
    where a.distribution_id = ${distributionId} and a.agreed_revision = a.revision and a.wallet_proof_id is not null and a.received_at is null
      and not exists (select 1 from public.payout_attempts p where p.allocation_id = a.id
                      and p.state not in ('prepared', 'rejected', 'released', 'failed'))
    order by a.position`);

  const items = [];
  for (const row of rows) {
    let quote: Quote;
    try {
      quote = await createQuote(row.id);
    } catch (error) {
      items.push({ allocationId: row.id, name: row.display_name, ready: false as const, reason: error instanceof Error ? error.message : "Couldn’t price this payment." });
      continue;
    }
    if (quote.maxFee > BigInt(row.agreed_max_fee_micro ?? "0")) {
      if (!(await invalidateConsent(row.id, "The delivery fee rose above what they agreed to. They need to agree again."))) continue;
      items.push({ allocationId: row.id, name: row.display_name, ready: false as const, reason: "The delivery fee rose above what they agreed to. They need to agree again." });
      continue;
    }
    items.push({
      ready: true as const,
      allocationId: row.id,
      name: row.display_name,
      revision: quote.revision,
      quoteId: quote.id,
      chain: quote.chain,
      destination: row.destination_address,
      gross: quote.gross,
      maxFee: quote.maxFee,
      minNet: quote.minNet,
      createsAccount: quote.createsAccount,
      expiresAt: quote.expiresAt.toISOString(),
    });
  }
  const ready = items.filter((item) => item.ready);
  const burns = ready.filter((item) => item.chain === "solana");
  const account = await providers().base.getAccount(payday.source_address as Address);
  const burnTotal = sum(burns.map((b) => b.gross));
  const needsApproval = burnTotal > 0n && account.allowance < burnTotal;
  const gasBudget = await providers().base.estimateGasBudget({
    approvals: needsApproval ? 1 : 0,
    transfers: ready.length - burns.length,
    burns: burns.length,
  });
  const total = sum(ready.map((r) => r.gross));
  const addresses = ready.map((r) => r.destination.toLowerCase());
  return {
    items,
    total,
    source: { address: payday.source_address, usdc: account.usdc, eth: account.eth },
    signatures: ready.length + (needsApproval ? 1 : 0),
    needsApproval,
    gasBudget,
    problems: [
      ...(ready.length > 0 && account.usdc < total ? ["The paying wallet doesn’t hold enough test USDC for these payments."] : []),
      ...(ready.length > 0 && account.eth < gasBudget ? ["The paying wallet needs more Base Sepolia ETH for network fees."] : []),
      ...(new Set(addresses).size < addresses.length ? ["Two people gave the same wallet. Check with them before you pay."] : []),
    ],
  };
}

export const Lock = z
  .object({ items: z.array(z.object({ allocationId: z.uuid(), revision: z.number().int(), quoteId: z.uuid() })).min(1).max(5) })
  .strict();

/** Freezes exactly what was on the review screen. Anything that moved since then is refused. */
export async function lockPayments(person: Person, distributionId: string, input: z.infer<typeof Lock>): Promise<void> {
  if (new Set(input.items.map((i) => i.allocationId)).size !== input.items.length) {
    throw new AppError(422, "DUPLICATE", "Each person can only be paid once.");
  }
  await transaction(async (tx) => {
    await leadGuard(tx, person, distributionId);
    for (const item of input.items) {
      const [row] = await tx<(ReadyRow & { locked_at: Date | null; received_at: Date | null; wallet_proof_id: string | null })[]>`
        select * from public.allocations where id = ${item.allocationId} and distribution_id = ${distributionId} for update`;
      if (!row) throw notFound();
      if (row.received_at) throw new AppError(409, "RECEIVED", `${row.display_name} has already been paid.`);
      if (row.revision !== item.revision || row.agreed_revision !== row.revision || !row.wallet_proof_id) {
        throw new AppError(409, "CHANGED", `${row.display_name}’s details changed since you reviewed them. Review the payday again.`);
      }
      const [quote] = await tx<{ max_fee_micro: string; min_net_micro: string }[]>`
        select max_fee_micro, min_net_micro from public.quotes
        where id = ${item.quoteId} and allocation_id = ${row.id} and revision = ${row.revision} and expires_at > now()`;
      if (!quote) throw new AppError(409, "QUOTE_EXPIRED", "These prices have expired. Review the payday again for current ones.");
      if (BigInt(quote.max_fee_micro) > BigInt(row.agreed_max_fee_micro ?? "0")) {
        throw new AppError(409, "OVER_CAP", `The delivery fee is above what ${row.display_name} agreed to.`);
      }
      const snapshot = {
        revision: row.revision,
        chain: row.chain,
        destination: row.destination_address,
        gross: row.gross_micro,
        maxFee: quote.max_fee_micro,
        minNet: quote.min_net_micro,
      };
      await tx`update public.allocations set locked_at = now(), locked_snapshot = ${tx.json(snapshot)} where id = ${row.id}`;
    }
  });
}

export async function unlockPayment(person: Person, distributionId: string, allocationId: string): Promise<void> {
  await transaction(async (tx) => {
    await leadGuard(tx, person, distributionId);
    const [mine] = await tx`select 1 from public.allocations where id = ${allocationId} and distribution_id = ${distributionId} for update`;
    if (!mine) throw notFound();
    const [busy] = await tx`
      select 1 from public.payout_attempts where allocation_id = ${allocationId} and state = any(${OPEN_WITH_POSSIBLE_FUNDS as unknown as string[]}) limit 1`;
    if (busy) throw new AppError(409, "IN_PROGRESS", "This payment may already be on its way, so it can’t be reopened.");
    await tx`update public.payout_attempts set state = 'released', updated_at = now() where allocation_id = ${allocationId} and state = 'prepared'`;
    await tx`update public.allocations set locked_at = null, locked_snapshot = null where id = ${allocationId} and distribution_id = ${distributionId} and received_at is null`;
  });
}

/* ---------- signing ---------- */

/** A bounded USDC approval for the locked Solana payments and nothing more. */
export async function prepareApproval(person: Person, distributionId: string) {
  const { source, needed } = await transaction(async (tx) => {
    const payday = await leadGuard(tx, person, distributionId);
    const rows = await tx<{ gross_micro: string }[]>`
      select a.gross_micro from public.allocations a
      where a.distribution_id = ${distributionId} and a.locked_at is not null and a.received_at is null and a.chain = 'solana'
        and not exists (select 1 from public.payout_attempts p where p.allocation_id = a.id
                        and p.state in ('submitted', 'source_confirmed', 'attested', 'delivering', 'received', 'needs_attention'))`;
    return { source: payday.source_address as Address, needed: sum(rows.map((r) => BigInt(r.gross_micro))) };
  });
  if (needed === 0n) return { needed: false as const };
  const account = await providers().base.getAccount(source);
  if (account.allowance >= needed) return { needed: false as const };
  return { needed: true as const, amount: needed, call: calls.approve(needed), from: source };
}

type StoredExpectation = { kind: "transfer"; from: Address; to: Address; amount: string } | {
  kind: "burn"; from: Address; amount: string; mintRecipient: Hex; maxFee: string; minFinalityThreshold: number; hookData: Hex; owner: string;
};

function toExpectation(stored: StoredExpectation): Expectation {
  return stored.kind === "transfer"
    ? { ...stored, amount: BigInt(stored.amount) }
    : { ...stored, amount: BigInt(stored.amount), maxFee: BigInt(stored.maxFee) };
}

/**
 * Builds one exact payment. Refuses while any earlier attempt for this person
 * might have moved money, which is what stops a refresh from paying twice.
 */
export async function preparePayment(person: Person, distributionId: string, allocationId: string) {
  const [locked] = await asUser(person.id, (tx) => tx<{ source_address: string; locked_snapshot: { revision: number } | null; agreed_max_fee_micro: string | null }[]>`
    select d.source_address, a.locked_snapshot, a.agreed_max_fee_micro from public.allocations a
    join public.distributions d on d.id = a.distribution_id
    where a.id = ${allocationId} and a.distribution_id = ${distributionId}`);
  if (!locked) throw notFound();
  if (!locked.locked_snapshot) throw new AppError(409, "NOT_LOCKED", "Review and confirm this payment first.");

  const [busy] = await db()`
    select 1 from public.payout_attempts where allocation_id = ${allocationId} and state = any(${OPEN_WITH_POSSIBLE_FUNDS as unknown as string[]}) limit 1`;
  if (busy) throw new AppError(409, "ALREADY_SENT", "A payment to this person may already be on its way. Check its status instead of sending again.");

  await reviveLateArrival(allocationId);

  const quote = await createQuote(allocationId);
  if (quote.maxFee > BigInt(locked.agreed_max_fee_micro ?? "0")) {
    if (!(await invalidateConsent(allocationId, "The delivery fee rose above what they agreed to. They need to agree again."))) {
      throw new AppError(409, "ALREADY_SENT", "A payment to this person may already be on its way. Check its status instead of sending again.");
    }
    throw new AppError(409, "OVER_CAP", "The delivery fee rose above what this person agreed to. They need to agree again before you can pay.");
  }

  const source = locked.source_address as Address;
  const account = await providers().base.getAccount(source);
  if (account.usdc < quote.gross) throw new AppError(422, "LOW_USDC", "The paying wallet doesn’t hold enough test USDC for this payment.");
  if (account.eth === 0n) throw new AppError(422, "LOW_GAS", "The paying wallet has no Base Sepolia ETH for the network fee.");
  if (quote.chain === "solana" && account.allowance < quote.gross) {
    throw new AppError(409, "APPROVE_FIRST", "Approve the USDC for Solana payments first.");
  }

  const [target] = await db()<{ destination_address: string }[]>`select destination_address from public.allocations where id = ${allocationId}`;
  let stored: StoredExpectation;
  if (quote.chain === "base") {
    stored = { kind: "transfer", from: source, to: target!.destination_address as Address, amount: quote.gross.toString() };
  } else {
    const owner = parseSolanaAddress(target!.destination_address);
    stored = {
      kind: "burn",
      from: source,
      owner,
      amount: quote.gross.toString(),
      mintRecipient: addressToBytes32(await usdcAccountFor(owner)),
      maxFee: quote.maxFee.toString(),
      minFinalityThreshold: quote.finalityThreshold!,
      hookData: forwardingHook(quote.createsAccount ? addressToBytes32(owner) : undefined),
    };
  }
  const call: PreparedCall = calls.for(toExpectation(stored));

  try {
    return await transaction(async (tx) => {
      await leadGuard(tx, person, distributionId);
      const [row] = await tx<{ revision: number; locked_snapshot: { revision: number; destination: string; gross: string } | null }[]>`
        select revision, locked_snapshot from public.allocations where id = ${allocationId} for update`;
      if (!row?.locked_snapshot || row.revision !== quote.revision || row.locked_snapshot.revision !== quote.revision ||
          row.locked_snapshot.gross !== quote.gross.toString() || row.locked_snapshot.destination !== target!.destination_address) {
        throw new AppError(409, "CHANGED", "This payment changed since you confirmed it. Review the payday again.");
      }
      // A prepared call the wallet never saw can be replaced safely.
      await tx`update public.payout_attempts set state = 'released', updated_at = now() where allocation_id = ${allocationId} and state = 'prepared'`;
      const [attempt] = await tx<{ id: string; operation_key: string }[]>`
        insert into public.payout_attempts (allocation_id, quote_id, revision, chain, expected, call, prepared_block, prepared_nonce)
        values (${allocationId}, ${quote.id}, ${quote.revision}, ${quote.chain}, ${tx.json(stored)}, ${tx.json(call)}, ${account.block.toString()}, ${account.pendingNonce})
        returning id, operation_key`;
      await journal(tx, attempt!.operation_key, "prepared", { chain: quote.chain, gross: quote.gross.toString(), maxFee: quote.maxFee.toString() });
      return {
        attemptId: attempt!.id,
        from: source,
        call,
        chain: quote.chain,
        gross: quote.gross,
        maxFee: quote.maxFee,
        minNet: quote.minNet,
        destination: target!.destination_address,
        expiresAt: quote.expiresAt.toISOString(),
      };
    });
  } catch (error) {
    if (isUniqueViolation(error, "one_open_attempt")) {
      throw new AppError(409, "ALREADY_SENT", "A payment to this person may already be on its way. Check its status instead of sending again.");
    }
    throw error;
  }
}

/** A payment we had closed as unsent can still land late. Look once more before building another. */
async function reviveLateArrival(allocationId: string): Promise<void> {
  const closed = await db()<{ id: string; operation_key: string; expected: StoredExpectation; prepared_block: string }[]>`
    select id, operation_key, expected, prepared_block from public.payout_attempts
    where allocation_id = ${allocationId} and state in ('released', 'rejected') and signature_requested_at is not null`;
  for (const attempt of closed) {
    const [match] = await unclaimedMatches(toExpectation(attempt.expected), BigInt(attempt.prepared_block));
    if (!match) continue;
    await db()`
      update public.payout_attempts set state = 'submitted', source_tx_hash = ${match.txHash}, checks = 0, next_check_at = now(), updated_at = now()
      where id = ${attempt.id}`;
    await journal(db(), attempt.operation_key, "late_arrival", { txHash: match.txHash });
    throw new AppError(409, "ALREADY_SENT", "We found an earlier payment to this person on Base. It’s being tracked, so don’t send another.");
  }
}

async function ownAttempt(tx: Tx, person: Person, attemptId: string) {
  const [row] = await tx<{ id: string; operation_key: string; state: AttemptState; quote_ok: boolean; expected: StoredExpectation; prepared_nonce: number; prepared_block: string; signature_requested_at: Date | null }[]>`
    select p.id, p.operation_key, p.state, p.expected, p.prepared_nonce, p.prepared_block, p.signature_requested_at, q.expires_at > now() as quote_ok
    from public.payout_attempts p
    join public.quotes q on q.id = p.quote_id
    join public.allocations a on a.id = p.allocation_id
    join public.distributions d on d.id = a.distribution_id
    join public.team_members m on m.team_id = d.team_id and m.user_id = ${person.id}
    where p.id = ${attemptId} for update of p`;
  if (!row) throw notFound();
  return row;
}

/** Written before the wallet opens, so a crash after signing can always be recovered. */
export async function markSignatureRequested(person: Person, attemptId: string): Promise<void> {
  await transaction(async (tx) => {
    const [terms] = await tx<{ current: boolean }[]>`
      select a.locked_at is not null and a.revision = p.revision as current
      from public.allocations a join public.payout_attempts p on p.allocation_id = a.id where p.id = ${attemptId} for update of a`;
    const attempt = await ownAttempt(tx, person, attemptId);
    if (attempt.state !== "prepared") throw new AppError(409, "ALREADY_OPENED", "Your wallet was already opened for this payment. Check its status first.");
    // Another tab may have reopened this payment, or sent it back to the recipient, since it was prepared.
    if (!terms?.current) throw new AppError(409, "CHANGED", "This payment changed since you confirmed it. Review the payday again.");
    if (!attempt.quote_ok) throw new AppError(409, "QUOTE_EXPIRED", "This price has expired. Start this payment again for a current one.");
    await tx`update public.payout_attempts set state = 'signature_requested', signature_requested_at = now(), updated_at = now(), next_check_at = now() + interval '20 seconds' where id = ${attemptId}`;
    await journal(tx, attempt.operation_key, "signature_requested");
  });
}

/** The browser’s hash is only a hint about where to look. */
export async function submitHash(person: Person, attemptId: string, txHash: string): Promise<void> {
  await transaction(async (tx) => {
    const attempt = await ownAttempt(tx, person, attemptId);
    if (attempt.state !== "signature_requested") return;
    await tx`update public.payout_attempts set state = 'submitted', source_tx_hash = ${txHash}, checks = 0, next_check_at = now(), updated_at = now() where id = ${attemptId}`;
    await journal(tx, attempt.operation_key, "hash_reported", { txHash });
  });
  await reconcileAttempt(attemptId);
}

/**
 * Closes an attempt where the wallet refused or the lead gave up. Only allowed
 * once Base shows no matching payment and nothing pending from the wallet.
 */
export async function closeUnsent(person: Person, attemptId: string, reason: "rejected" | "abandoned"): Promise<{ closed: boolean; message: string }> {
  const attempt = await transaction((tx) => ownAttempt(tx, person, attemptId));
  if (attempt.state === "prepared") {
    await db()`update public.payout_attempts set state = 'released', updated_at = now() where id = ${attemptId} and state = 'prepared'`;
    return { closed: true, message: "Cancelled. Nothing was sent." };
  }
  if (attempt.state !== "signature_requested") return { closed: false, message: "This payment is already being tracked on the network." };

  const expected = toExpectation(attempt.expected);
  const account = await providers().base.getAccount(expected.from);
  if (account.pendingNonce !== account.latestNonce) {
    return { closed: false, message: "Your wallet has a transaction waiting on Base. Let it finish or cancel it in your wallet, then check again." };
  }
  const matches = await unclaimedMatches(expected, BigInt(attempt.prepared_block));
  if (matches.length > 0) {
    await reconcileAttempt(attemptId, true);
    return { closed: false, message: "We found this payment on Base, so it’s being tracked. Don’t send it again." };
  }
  const waited = Date.now() - (attempt.signature_requested_at?.getTime() ?? 0);
  if (reason === "abandoned" && waited < 60_000) {
    return { closed: false, message: "Your wallet may still be sending this. Wait a minute, then check again." };
  }
  await transaction(async (tx) => {
    const now = await ownAttempt(tx, person, attemptId);
    if (now.state !== "signature_requested") return;
    await tx`update public.payout_attempts set state = ${reason === "rejected" ? "rejected" : "released"}, updated_at = now() where id = ${attemptId}`;
    await journal(tx, now.operation_key, reason, { nonce: account.latestNonce });
  });
  return { closed: true, message: "Nothing was sent. You can try this payment again." };
}

/* ---------- reconciliation ---------- */

type AttemptRow = {
  id: string; operation_key: string; allocation_id: string; chain: Chain; state: AttemptState; expected: StoredExpectation;
  prepared_block: string; source_tx_hash: string | null; message_nonce: string | null; forward_state: string | null;
  destination_tx: string | null; net_micro: string | null; checks: number; environment: "testnet" | "local_stack";
};

async function unclaimedMatches(expected: Expectation, fromBlock: bigint) {
  const matches = await providers().base.findMatching(expected, fromBlock);
  if (matches.length === 0) return matches;
  const used = await db()<{ tx_hash: string; log_index: number }[]>`
    select tx_hash, log_index from public.chain_receipts where chain = 'base' and tx_hash = any(${matches.map((m) => m.txHash)})`;
  return matches.filter((m) => !used.some((u) => u.tx_hash === m.txHash && u.log_index === m.logIndex));
}

async function setState(row: AttemptRow, state: AttemptState, fields: Partial<Record<"source_tx_hash" | "message_nonce" | "message_body" | "attestation" | "forward_state" | "destination_tx" | "net_micro" | "last_error", string | null>> = {}) {
  const changed = state !== row.state;
  await db()`
    update public.payout_attempts set ${db()({ ...fields, state })}, updated_at = now(), checks = ${changed ? 0 : row.checks} where id = ${row.id}`;
  if (changed) await journal(db(), row.operation_key, state, fields.last_error ? { note: fields.last_error } : {});
  Object.assign(row, fields, { state, checks: changed ? 0 : row.checks });
}

async function recordSource(row: AttemptRow, receipt: SourceReceipt): Promise<boolean> {
  try {
    await db()`
      insert into public.chain_receipts (attempt_id, chain, leg, tx_hash, log_index, amount_micro, block, environment)
      values (${row.id}, 'base', 'source', ${receipt.txHash}, ${receipt.logIndex}, ${row.expected.amount}, ${receipt.blockNumber.toString()}, ${row.environment})
      on conflict (attempt_id, leg) do nothing`;
    return true;
  } catch (error) {
    // Same on-chain event already settled another payment. It can’t count twice.
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}

async function markReceived(row: AttemptRow, net: bigint) {
  await transaction(async (tx) => {
    await tx`update public.payout_attempts set state = 'received', net_micro = ${net.toString()}, last_error = null, updated_at = now() where id = ${row.id}`;
    await tx`update public.allocations set received_at = coalesce(received_at, now()), received_net_micro = ${net.toString()}, attention = null where id = ${row.allocation_id}`;
    await journal(tx, row.operation_key, "received", { net: net.toString() });
  });
  row.state = "received";
}

/** Moves one attempt as far as the networks allow right now. Every step can be repeated safely. */
async function advance(row: AttemptRow): Promise<void> {
  const { base, circle, solana } = providers();
  const expected = toExpectation(row.expected);

  if (row.state === "signature_requested") {
    const [match] = await unclaimedMatches(expected, BigInt(row.prepared_block));
    if (!match) return;
    await setState(row, "submitted", { source_tx_hash: match.txHash });
  }

  if (row.state === "submitted") {
    const check = await base.verifySource(row.source_tx_hash as Hash, expected);
    if (check.state === "not_found") {
      // A sped-up transaction lands under a different hash, so look for the payment itself.
      const [match] = await unclaimedMatches(expected, BigInt(row.prepared_block));
      if (!match || match.txHash === row.source_tx_hash) return;
      await setState(row, "submitted", { source_tx_hash: match.txHash });
      return advance(row);
    }
    if (check.state === "reverted") return setState(row, "failed", { last_error: "Base rejected the transaction." });
    if (check.state === "mismatch") {
      return setState(row, "signature_requested", { source_tx_hash: null, last_error: `The reported transaction has the ${check.reason}.`.slice(0, 200) });
    }
    if (check.state === "confirming") return;
    if (!(await recordSource(row, check.receipt))) {
      return setState(row, "signature_requested", { source_tx_hash: null, last_error: "That transaction already paid someone else." });
    }
    if (expected.kind === "transfer") return markReceived(row, expected.amount);
    await setState(row, "source_confirmed", { last_error: null });
  }

  if ((row.state === "source_confirmed" || row.state === "attested") && expected.kind === "burn" && row.expected.kind === "burn") {
    const reply = await circle.getMessage(row.source_tx_hash!);
    if (reply.state === "waiting") {
      if (row.state === "source_confirmed") await setState(row, "source_confirmed", { last_error: delayText(reply.reason) });
      return;
    }
    const { message } = reply;
    const owner = parseSolanaAddress(row.expected.owner);
    const net = message.burn.amount - message.burn.feeExecuted;
    const wrong =
      message.sourceDomain !== NETWORKS.base.cctpDomain ||
      message.destinationDomain !== NETWORKS.solana.cctpDomain ||
      message.recipient !== addressToBytes32(parseProgram(NETWORKS.solana.tokenMessengerMinterV2)) ||
      message.burn.mintRecipient !== expected.mintRecipient ||
      message.burn.amount !== expected.amount ||
      message.burn.feeExecuted > expected.maxFee ||
      !isAddressEqual(`0x${message.burn.burnToken.slice(-40)}`, NETWORKS.base.usdc) ||
      !isAddressEqual(`0x${message.burn.messageSender.slice(-40)}`, expected.from);
    if (wrong) return setState(row, "needs_attention", { last_error: "Circle’s record doesn’t match this payment." });
    await setState(row, "attested", {
      message_nonce: message.nonce,
      message_body: reply.raw,
      attestation: reply.attestation,
      forward_state: reply.forward,
      net_micro: net.toString(),
    });
    const destination = reply.destinationTx ?? (await solana.findMintByNonce(message.nonce));
    if (!destination) return;
    await setState(row, "delivering", { destination_tx: destination, last_error: null });
    return deliver(row, owner, net);
  }

  if (row.state === "delivering" && row.expected.kind === "burn") {
    return deliver(row, parseSolanaAddress(row.expected.owner), BigInt(row.net_micro!));
  }
}

const parseProgram = (value: string) => value as Parameters<typeof addressToBytes32>[0];

async function deliver(row: AttemptRow, owner: ReturnType<typeof parseSolanaAddress>, net: bigint) {
  const check = await providers().solana.verifyMint(row.destination_tx!, {
    owner,
    usdcAccount: await usdcAccountFor(owner),
    amount: net,
    nonce: row.message_nonce as Hex,
  });
  if (check.state === "confirming") return;
  if (check.state === "not_found") {
    // The forwarder may have replaced this transaction. The nonce account is used once, by whichever delivery really landed.
    const landed = await providers().solana.findMintByNonce(row.message_nonce as Hex);
    if (landed && landed !== row.destination_tx) {
      await setState(row, "delivering", { destination_tx: landed });
      return deliver(row, owner, net);
    }
    // Still nothing after a few looks: ask Circle again instead of waiting on a transaction that may never appear.
    if (!landed && row.checks >= 4) await setState(row, "attested", { destination_tx: null });
    return;
  }
  if (check.state === "failed") return setState(row, "attested", { destination_tx: null, last_error: "A delivery on Solana failed. It can be tried again." });
  if (check.state === "mismatch") return setState(row, "needs_attention", { last_error: `The Solana delivery shows ${check.reason}.` });
  await db()`
    insert into public.chain_receipts (attempt_id, chain, leg, tx_hash, amount_micro, block, environment)
    values (${row.id}, 'solana', 'destination', ${row.destination_tx}, ${check.amount.toString()}, ${check.slot.toString()}, ${row.environment})
    on conflict (attempt_id, leg) do nothing`;
  await markReceived(row, check.amount);
}

/** Runs one attempt under a short lease, so two workers never process it together. */
export async function reconcileAttempt(attemptId: string, force = true): Promise<AttemptState | null> {
  const [row] = await db()<AttemptRow[]>`
    update public.payout_attempts p set locked_until = now() + interval '45 seconds', checks = p.checks + 1,
      next_check_at = now() + make_interval(secs => least(300, 4 * power(1.6, least(p.checks, 12))))
    from public.allocations a, public.distributions d
    where p.id = ${attemptId} and a.id = p.allocation_id and d.id = a.distribution_id
      and (p.locked_until is null or p.locked_until < now())
      and (${force} or p.next_check_at <= now())
      and p.state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering')
      and d.environment = ${env().environment}
    returning p.*, d.environment`;
  if (!row) return null;
  try {
    await advance(row);
  } catch (error) {
    const message = error instanceof ProviderError ? error.message : "The network didn’t answer. We’ll keep checking.";
    log("warn", "reconcile_failed", { attemptId, state: row.state, error });
    await db()`update public.payout_attempts set last_error = ${message.slice(0, 200)} where id = ${attemptId}`;
  } finally {
    await db()`update public.payout_attempts set locked_until = null where id = ${attemptId}`;
  }
  return row.state;
}

/** One bounded pass over whatever is due. Safe to call from a schedule or a page. */
export async function reconcileDue(limit = 10): Promise<{ checked: number }> {
  const due = await db()<{ id: string }[]>`
    select id from public.payout_attempts
    where state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering') and next_check_at <= now()
    order by next_check_at limit ${limit}`;
  for (const { id } of due) await reconcileAttempt(id, false);
  return { checked: due.length };
}

/** Called while someone has the page open. Both the lead and the recipient may trigger it. */
export async function reconcilePayday(person: Person, distributionId: string, force: boolean): Promise<void> {
  const rows = await asUser(person.id, (tx) => tx<{ id: string }[]>`
    select p.id from public.payout_attempts p join public.allocations a on a.id = p.allocation_id
    where a.distribution_id = ${distributionId} and p.state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering')`);
  for (const { id } of rows) await reconcileAttempt(id, force);
}

export async function reconcileAllocation(person: Person, allocationId: string): Promise<void> {
  const rows = await asUser(person.id, (tx) => tx<{ id: string }[]>`
    select id from public.payout_attempts where allocation_id = ${allocationId}
      and state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering')`);
  for (const { id } of rows) await reconcileAttempt(id, false);
}
