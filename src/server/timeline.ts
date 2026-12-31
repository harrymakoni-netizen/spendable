import "server-only";
import { buildTimeline, type TimelineEntry, type TimelineFacts } from "@/domain/timeline";
import type { AttemptState } from "@/domain/status";
import { db } from "./db";

/** Histories for payments the caller has already been allowed to see. Always check access before calling this. */
export async function timelinesFor(allocationIds: string[]): Promise<Record<string, TimelineEntry[]>> {
  if (allocationIds.length === 0) return {};
  const rows = await db()<
    {
      id: string; chain: "base" | "solana" | null; agreed_at: Date | null; agreed_min_net_micro: string | null; state: AttemptState | null; source_tx_hash: string | null;
      forward_state: string | null; received_at: Date | null; events: Record<string, string> | null; receipts: { leg: string; hash: string; at: string; micro: string }[] | null;
    }[]
  >`
    select a.id, a.chain, a.agreed_at, a.agreed_min_net_micro, a.received_at, p.state, p.source_tx_hash, p.forward_state,
      (select jsonb_object_agg(j.event, j.at) from (select event, max(at) as at from public.operation_journal where operation_key = p.operation_key group by event) j) as events,
      (select jsonb_agg(jsonb_build_object('leg', r.leg, 'hash', r.tx_hash, 'at', r.verified_at, 'micro', r.amount_micro::text)) from public.chain_receipts r where r.attempt_id = p.id) as receipts
    from public.allocations a
    left join lateral (select * from public.payout_attempts where allocation_id = a.id order by created_at desc limit 1) p on true
    where a.id = any(${allocationIds})`;
  return Object.fromEntries(
    rows.map((r) => {
      const leg = (name: string) => r.receipts?.find((x) => x.leg === name) ?? null;
      const facts: TimelineFacts = {
        chain: r.chain, agreedAt: r.agreed_at?.toISOString() ?? null, minimumMicro: r.agreed_min_net_micro, state: r.state, reportedTx: r.source_tx_hash,
        forwardFailed: r.forward_state === "failed" && r.received_at === null, times: (r.events ?? {}) as TimelineFacts["times"], source: leg("source"), destination: leg("destination"),
      };
      return [r.id, buildTimeline(facts)];
    }),
  );
}
