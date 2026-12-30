import Link from "next/link";
import type { ReactNode } from "react";
import { formatCents, formatUsdc } from "@/domain/money";

/** “Spend” and “able” with the tear line between them. */
export function Wordmark() {
  return (
    <span className="inline-flex items-center font-display text-[1.25rem] leading-none sm:text-[1.4rem] font-semibold tracking-[-0.03em]">
      Spend
      <svg aria-hidden="true" width="7" height="28" viewBox="0 0 7 28" className="mx-[1px]">
        <path d="M3.5 1v26" stroke="currentColor" strokeWidth="1.75" strokeDasharray="3 3" />
      </svg>
      able
    </span>
  );
}

export function Header() {
  return (
    <header className="border-b-[1.5px] border-rule">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-x-3 px-4 py-2 sm:px-8">
        <Link href="/" className="inline-flex min-h-11 items-center" aria-label="Spendable home">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="flex gap-3.5 text-[0.9rem] font-medium sm:gap-7 sm:text-base">
          <Link href="/demo" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Example</Link>
          <Link href="/paydays/new" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Payouts</Link>
          <Link href="/impact" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Activity</Link>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-20 border-t-[1.5px] border-rule">
      <div className="mx-auto max-w-6xl px-4 py-8 text-[0.9375rem] text-moss sm:px-8">
        <p className="max-w-[68ch]">
          Spendable is a hackathon pilot by Harry Makoni. It runs on test networks only and can’t move real money. USDC is issued by Circle, and virtual
          cards use the Vibed Cards API. Neither company has endorsed this project.
        </p>
      </div>
    </footer>
  );
}

export function Page({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10 focus:bg-paper focus:px-3 focus:py-2">Skip to content</a>
      <Header />
      <main id="main" className={`mx-auto px-4 sm:px-8 ${narrow ? "max-w-2xl" : "max-w-6xl"}`}>{children}</main>
      <Footer />
    </>
  );
}

export function Usdc({ micro, unit = true, className = "" }: { micro: bigint; unit?: boolean; className?: string }) {
  return (
    <span className={`money whitespace-nowrap ${className}`}>
      {formatUsdc(micro)}
      {unit && <span className="ml-[0.3em] font-sans text-[0.72em] font-semibold tracking-normal">USDC</span>}
    </span>
  );
}
export function Usd({ cents, className = "" }: { cents: bigint; className?: string }) {
  return <span className={`money whitespace-nowrap ${className}`}>${formatCents(cents)}</span>;
}

export function Notice({ tone = "info", children, live = false }: { tone?: "info" | "problem" | "good"; children: ReactNode; live?: boolean }) {
  const look = { info: "border-ink bg-paper", problem: "border-brick bg-brickwash text-brick", good: "border-ink bg-limewash" }[tone];
  return (
    <div role={tone === "problem" ? "alert" : live ? "status" : undefined} className={`rounded-md border-[1.5px] px-4 py-3 ${look}`}>
      {children}
    </div>
  );
}

/** Rows of label and figure that always add up in plain sight. */
export function Ledger({ rows, label }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; note?: ReactNode }[]; label?: string }) {
  return (
    <dl aria-label={label} className="border-t-[1.5px] border-ink">
      {rows.map((row, i) => (
        <div key={i} className={`flex items-baseline justify-between gap-4 border-b border-rule py-2.5 ${row.strong ? "font-semibold" : ""}`}>
          <dt className="min-w-0">
            {row.label}
            {row.note && <span className="block text-[0.9375rem] font-normal text-moss">{row.note}</span>}
          </dt>
          <dd className="shrink-0 text-right">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function NetworkMark({ network }: { network: "base" | "solana" | null }) {
  if (!network) return <span className="text-moss">Not chosen</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className={`size-3 rounded-sm border-[1.5px] border-ink ${network === "solana" ? "bg-lime" : "bg-ink"}`} />
      {network === "solana" ? "Solana" : "Base"}
    </span>
  );
}
