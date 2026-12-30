import "server-only";
import { isAddressEqual, type Address } from "viem";
import type { Chain } from "@/config/networks";
import { parseSolanaAddress } from "@/providers/solana";
import { db } from "./db";
import { AppError, notFound } from "./errors";
import { providers } from "./providers";

export type Quote = {
  id: string;
  allocationId: string;
  revision: number;
  chain: Chain;
  gross: bigint;
  maxFee: bigint;
  minNet: bigint;
  createsAccount: boolean;
  finalityThreshold: number | null;
  expiresAt: Date;
};

const QUOTE_MINUTES = 5;

/**
 * The most a recipient agrees to lose to delivery: the live fee plus a quarter,
 * rounded up to a cent, so small gas moves don’t send everyone back to re-agree.
 */
export function feeCap(maxFee: bigint): bigint {
  const padded = (maxFee * 5n + 3n) / 4n;
  return ((padded + 9_999n) / 10_000n) * 10_000n;
}

/** Fresh price for one person’s current choice. Always asks the provider. */
export async function createQuote(allocationId: string): Promise<Quote> {
  const [row] = await db()<
    { gross_micro: string; revision: number; chain: Chain | null; destination_address: string | null; source_address: string }[]
  >`
    select a.gross_micro, a.revision, a.chain, a.destination_address, d.source_address
    from public.allocations a join public.distributions d on d.id = a.distribution_id where a.id = ${allocationId}`;
  if (!row) throw notFound();
  if (!row.chain || !row.destination_address) throw new AppError(409, "NOT_READY", "This person hasn’t finished choosing yet.");
  const gross = BigInt(row.gross_micro);
  let protocolFee = 0n;
  let forwardFee = 0n;
  let createsAccount = false;
  let finality: number | null = null;

  if (row.chain === "base") {
    if (isAddressEqual(row.destination_address as Address, row.source_address as Address)) {
      throw new AppError(422, "SAME_WALLET", "This wallet is the one paying. The recipient needs to use their own.");
    }
  } else {
    const account = await providers().solana.getUsdcAccount(parseSolanaAddress(row.destination_address));
    if (account.exists && !account.valid) throw new AppError(422, "BAD_USDC_ACCOUNT", account.problem ?? "This wallet can’t receive USDC.");
    createsAccount = !account.exists;
    const fees = await providers().circle.getFees(gross, createsAccount);
    protocolFee = fees.protocolFee;
    forwardFee = fees.forwardFee;
    finality = fees.finalityThreshold;
    if (fees.maxFee >= gross) throw new AppError(422, "TOO_SMALL", "The delivery fee is more than this payment. Base would work instead.");
  }
  const maxFee = protocolFee + forwardFee;
  const [quote] = await db()<{ id: string; expires_at: Date }[]>`
    insert into public.quotes (allocation_id, revision, chain, gross_micro, protocol_fee_micro, forward_fee_micro, max_fee_micro,
      min_net_micro, creates_account, finality_threshold, expires_at)
    values (${allocationId}, ${row.revision}, ${row.chain}, ${gross.toString()}, ${protocolFee.toString()}, ${forwardFee.toString()},
      ${maxFee.toString()}, ${(gross - maxFee).toString()}, ${createsAccount}, ${finality}, now() + make_interval(mins => ${QUOTE_MINUTES}))
    returning id, expires_at`;
  return {
    id: quote!.id,
    allocationId,
    revision: row.revision,
    chain: row.chain,
    gross,
    maxFee,
    minNet: gross - maxFee,
    createsAccount,
    finalityThreshold: finality,
    expiresAt: quote!.expires_at,
  };
}
