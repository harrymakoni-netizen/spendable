import Link from "next/link";
import type { ReactNode } from "react";
import { formatCents, formatUsdc } from "@/domain/money";
import { Logo } from "./logo";

export function Header() {
  return (
    <header className="bg-white">
      <div className="mx-auto flex h-16 max-w-[84rem] items-center justify-between gap-3 px-4 sm:h-20 sm:px-8">
        <Link href="/" className="inline-flex min-h-11 items-center" aria-label="Spendable home">
          <Logo className="h-[1.7rem] sm:h-9" />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-4 text-[0.9375rem] font-[560] sm:gap-8 sm:text-base">
          <Link href="/demo" className="hidden min-h-11 items-center underline-offset-4 hover:underline sm:inline-flex">Try a payday</Link>
          <Link href="/impact" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Activity</Link>
          <Link href="/paydays/new" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Payouts</Link>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="bg-ink text-white">
      <div className="mx-auto grid max-w-[84rem] gap-8 px-4 py-12 sm:px-8 md:grid-cols-[auto_1fr] md:gap-20">
        <Logo className="h-9" />
        <p className="max-w-[62ch] text-[0.9375rem] text-inkwash md:justify-self-end">
          A hackathon pilot by Harry Makoni. It runs on test networks only and can’t move real money. USDC is issued by Circle, and virtual cards use the Vibed
          Cards API. Neither company has endorsed this project.
        </p>
      </div>
    </footer>
  );
}

/** `app` screens sit on a tinted ground with white panels. Everything else is white. */
export function Page({ children, narrow = false, app = false, bleed = false }: { children: ReactNode; narrow?: boolean; app?: boolean; bleed?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-20 focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <Header />
      <main id="main" className={`flex-1 ${app ? "bg-mist" : ""}`}>
        {bleed ? children : <div className={`mx-auto px-4 pb-16 sm:px-8 ${narrow ? "max-w-[38rem]" : "max-w-[84rem]"}`}>{children}</div>}
      </main>
      <Footer />
    </div>
  );
}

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
        </label>
      ))}
    </span>
  );
}
