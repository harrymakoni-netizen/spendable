import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./logo";

export type PageProps = { children: ReactNode; narrow?: boolean; app?: boolean; bleed?: boolean };

function Header({ payouts }: { payouts: boolean }) {
  return (
    <header className="bg-white">
      <div className="mx-auto flex h-16 max-w-[84rem] items-center justify-between gap-3 px-4 sm:h-20 sm:px-8">
        <Link href="/" className="inline-flex min-h-11 items-center" aria-label="Spendable home">
          <Logo className="h-[1.7rem] sm:h-9" />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-4 text-[0.9375rem] font-[560] sm:gap-8 sm:text-base">
          <Link href="/demo" className="hidden min-h-11 items-center underline-offset-4 hover:underline sm:inline-flex">Try a payday</Link>
          <Link href="/impact" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Activity</Link>
          {payouts
            ? <Link href="/paydays/new" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Payouts</Link>
            : <Link href="/pilot" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Pilot</Link>}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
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
export function PageFrame({ children, narrow = false, app = false, bleed = false, payouts = false }: PageProps & { payouts?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-20 focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <Header payouts={payouts} />
      <main id="main" className={`flex-1 ${app ? "bg-mist" : ""}`}>
        {bleed ? children : <div className={`mx-auto px-4 pb-16 sm:px-8 ${narrow ? "max-w-[38rem]" : "max-w-[84rem]"}`}>{children}</div>}
      </main>
      <Footer />
    </div>
  );
}
