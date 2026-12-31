import { formatCents } from "@/domain/money";
import { LogoMark } from "./logo";

/** Only what the owner needs: balance, last four digits and whether it’s frozen. */
export function VirtualCard({ balance, last4, frozen, label, simulated = false }: { balance: bigint | null; last4: string | null; frozen: boolean; label: string; simulated?: boolean }) {
  return (
    <div className="pay-card" data-frozen={frozen || undefined}>
      <div className="flex items-start justify-between">
        <span className="[&_.fill-lime]:fill-current"><LogoMark className="h-8" /></span>
        {simulated && <span className="text-[0.875rem] leading-none font-[620] text-ink">Simulated card</span>}
      </div>
      <div>
        <p className="money text-[2.25rem] leading-none font-[680] tracking-[-0.04em]">{balance === null ? "Balance pending" : `$${formatCents(balance)}`}</p>
        <p className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 text-[0.875rem] tabular-nums">
          <span>{label}{last4 ? `, ends ${last4}` : ""}</span>
          <span className="inline-flex items-center gap-1.5 font-[620]">
            {frozen && <svg aria-hidden="true" viewBox="0 0 12 14" className="h-3.5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6V4a3 3 0 0 1 6 0v2" /><path d="M1 6h10v7H1z" fill="currentColor" /></svg>}
            {frozen ? "Frozen" : "Active"}
          </span>
        </p>
      </div>
    </div>
  );
}
