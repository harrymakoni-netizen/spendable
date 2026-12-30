import type { CSSProperties } from "react";
import { formatUsdc } from "@/domain/money";
import type { Network } from "@/domain/quote";
import { Tick } from "./ui";

export type Slice = { id: string; name: string; gross: bigint; network: Network | null; paid?: boolean };

/** One payment, sliced in proportion. Pale until sent, then filled in the network’s colour. */
export function PayBar({ slices, label }: { slices: Slice[]; label: string }) {
  const total = slices.reduce((sum, s) => sum + s.gross, 0n);
  return (
    <div className="@container">
      <ul aria-label={label} className="bar [--bar-height:4.5rem] @2xl:[--bar-height:7rem]">
        {slices.map((slice) => {
          const share = total === 0n ? 1 : Math.max(Number((slice.gross * 1000n) / total), 1);
          return (
            <li key={slice.id} className="slice" data-network={slice.network ?? undefined} data-paid={slice.paid || undefined} style={{ flex: `${share} 1 0`, minWidth: "var(--cut)" } as CSSProperties}>
              <span className={`truncate text-[0.8125rem] leading-tight font-[620] @2xl:text-base ${share < 140 ? "sr-only @2xl:not-sr-only" : ""}`}>
                {slice.name}
                {slice.paid && <Tick className="ml-1 inline size-3 @2xl:size-4" />}
                <span className="sr-only">{slice.paid ? ", paid" : slice.network ? "" : ", undecided"}</span>
              </span>
              <span className={`money hidden text-[1.375rem] leading-tight font-[680] tracking-[-0.03em] @2xl:block ${share < 120 ? "sr-only" : ""}`}>{formatUsdc(slice.gross)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
