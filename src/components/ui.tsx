import type { ReactNode } from "react";
import { formatCents, formatUsdc } from "@/domain/money";

export function Usdc({ micro, unit = true, className = "" }: { micro: bigint; unit?: boolean; className?: string }) {
  return (
    <span className={`money ${className}`}>
      {formatUsdc(micro)}
      {unit && " USDC"}
    </span>
  );
}
export function Usd({ cents, className = "" }: { cents: bigint; className?: string }) {
  return <span className={`money ${className}`}>${formatCents(cents)}</span>;
}

export function Notice({ tone = "info", children, live = false }: { tone?: "info" | "problem" | "good"; children: ReactNode; live?: boolean }) {
  const look = { info: "bg-inkwash/55", problem: "bg-brickwash text-brick", good: "bg-limewash" }[tone];
  return (
    <div role={tone === "problem" ? "alert" : live ? "status" : undefined} className={`rounded-md px-4 py-3 text-[0.9375rem] ${look}`}>{children}</div>
  );
}

/** Label and figure pairs. Only the total gets a line, the way a till receipt does it. */
export function Ledger({ rows, label }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; note?: ReactNode }[]; label?: string }) {
  return (
    <dl aria-label={label} className="grid gap-2">
      {rows.map((row, i) => (
        <div key={i} className={`flex items-baseline justify-between gap-4 ${row.strong ? "mt-1 border-t-2 border-ink pt-3 font-[640]" : ""}`}>
          <dt className="min-w-0">
            {row.label}
            {row.note && <span className="block text-[0.875rem] leading-snug font-[380] text-moss">{row.note}</span>}
          </dt>
          <dd className="shrink-0 text-right">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A slanted chip in the network’s colour, cut like the logo. */
export function NetworkMark({ network }: { network: "base" | "solana" | null }) {
  if (!network) return <span className="text-moss">Undecided</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden="true" viewBox="0 0 18 12" className={`h-3 w-auto ${network === "solana" ? "fill-lime" : "fill-ink"}`}><path d="M7 0h11l-7 12H0z" /></svg>
      {network === "solana" ? "Solana" : "Base"}
    </span>
  );
}

export function Tick({ className = "size-4" }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2.6"><path d="m2.5 8.5 3.6 3.6 7.4-8" /></svg>;
}

export function NetworkSwitch({ name, label, value, onChange, disabled }: {
  name: string; label: string; value: "base" | "solana" | null; onChange: (network: "base" | "solana") => void; disabled?: boolean;
}) {
  return (
    <span role="radiogroup" aria-label={label} className="switch">
      {(["base", "solana"] as const).map((network) => (
        <label key={network} className={`is-${network}`}>
          <input type="radio" name={name} disabled={disabled} checked={value === network} onChange={() => onChange(network)} />
          {network === "base" ? "Base" : "Solana"}
          <Tick className={`ml-1 size-3 ${value === network ? "" : "invisible"}`} />
        </label>
      ))}
    </span>
  );
}

/** Marks anything made up for the example, right where the made-up thing is. */
export function Simulated() {
  return <span className="inline-block rounded-sm bg-inkwash px-2 py-0.5 text-[0.8125rem] leading-snug font-[560]">Simulated</span>;
}
