import { formatCents } from "@/domain/money";
import { LogoMark } from "./logo";

/** Only what the owner needs: balance, last four digits and whether it’s frozen. */
export function VirtualCard({ balance, last4, frozen, label }: { balance: bigint | null; last4: string | null; frozen: boolean; label: string }) {
  return (
    <div className="pay-card" data-frozen={frozen || undefined}>
      <span className="[&_.fill-lime]:fill-current"><LogoMark className="h-8" /></span>
      <div>
        <p className="money text-[2.25rem] leading-none font-[680] tracking-[-0.04em]">{balance === null ? "Balance pending" : `$${formatCents(balance)}`}</p>
        <p className="mt-2.5 flex flex-wrap justify-between gap-x-4 text-[0.875rem] tabular-nums">
          <span>{label}{last4 ? `, ends ${last4}` : ""}</span>
          <span className="font-[620]">{frozen ? "Frozen" : "Active"}</span>
        </p>
      </div>
    </div>
  );
}
