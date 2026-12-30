import { formatUsdc } from "@/domain/money";
import type { Network } from "@/domain/quote";

export type Stub = { id: string; name: string; gross: bigint; network: Network | null; torn?: boolean; note?: string };

/**
 * The payday as one strip of paper, cut in proportion to each share. A stub
 * takes its network’s colour when chosen and tears off when paid.
 */
export function PayStrip({ stubs, label }: { stubs: Stub[]; label: string }) {
  const total = stubs.reduce((sum, stub) => sum + stub.gross, 0n);
  return (
    <div className="@container">
    <ul className="strip" aria-label={label}>
      {stubs.map((stub) => {
        const share = total === 0n ? 1 : Number((stub.gross * 1000n) / total);
        return (
          <li
            key={stub.id}
            className="stub"
            data-network={stub.network ?? undefined}
            data-torn={stub.torn || undefined}
            style={{ flex: `${Math.max(share, 1)} 1 0`, minWidth: "4.9rem" }}
          >
            <span className="truncate font-semibold leading-tight">{stub.name}</span>
            <span>
              <span className="money block text-[clamp(1.05rem,5.2cqi,1.7rem)] leading-tight">{formatUsdc(stub.gross)}</span>
              <span className="block text-[0.875rem] leading-snug">
                {stub.note ?? (stub.network === "solana" ? "Solana" : stub.network === "base" ? "Base" : "Undecided")}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
    </div>
  );
}
