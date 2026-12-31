import Link from "next/link";
import { HeroBar } from "@/components/hero-bar";
import { Showcase } from "@/components/showcase";
import { Page } from "@/components/page";
import { formatUsdc, parseUsdc } from "@/domain/money";
import { computeOutcome, EXAMPLE_CARD_PRICING, EXAMPLE_SOLANA_TRANSFER_MICRO } from "@/domain/quote";

const wrap = "mx-auto max-w-[84rem] px-4 sm:px-8";
const card = { creditCents: 10_000n, isNewCard: true, pricing: EXAMPLE_CARD_PRICING };
const maya = (network: "base" | "solana", withCard: boolean) =>
  computeOutcome({ network, gross: parseUsdc("360"), transferDeduction: EXAMPLE_SOLANA_TRANSFER_MICRO, card: withCard ? card : null }).outcome;
const columns = [
  { name: "Base", out: maya("base", false) },
  { name: "Solana", out: maya("solana", false) },
  { name: "Solana with $100 on a new card", out: maya("solana", true) },
];

export default function Home() {
  return (
    <Page bleed>
      <section>
        <div className={`${wrap} pt-7 pb-8 sm:pt-12 lg:pt-14 lg:pb-12`}>
          <h1 className="max-w-[17em] text-[clamp(2.4rem,5.9vw,5.4rem)]">Pay your team from Base. Let each person choose where to receive it.</h1>
          <div className="mt-6 flex flex-col gap-6 lg:mt-9 lg:flex-row lg:items-end lg:justify-between">
            <p className="max-w-[46ch] text-[1.0625rem] text-moss sm:text-[1.1875rem]">Your client sends one USDC payment. Everyone on the team picks Base or Solana from a private link, and you approve it all from your own wallet.</p>
            <div className="grid shrink-0 gap-2 sm:flex">
              <Link href="/demo" className="btn btn-primary">Try a payday</Link>
              <Link href="/paydays/new" className="btn btn-secondary">Create a payout</Link>
            </div>
          </div>
        </div>
        <HeroBar />
      </section>

      <Showcase />

      <section className={`${wrap} py-20 lg:py-28`} aria-labelledby="costs">
        <h2 id="costs" className="text-[clamp(2rem,4.4vw,3.5rem)]">What 360 USDC turns into</h2>
        <p className="mt-4 max-w-[56ch] text-moss sm:text-[1.0625rem]">Maya sees this before she decides. Base costs her nothing. Solana costs a little, and lets her spend some of it online.</p>
        <table className="mt-8 w-full border-collapse text-left text-[0.9375rem] sm:text-[1.125rem]">
          <thead>
            <tr className="align-bottom">
              <th scope="col"><span className="sr-only">Item</span></th>
              {columns.map((c) => <th key={c.name} scope="col" className="w-[24%] pb-4 pl-3 text-right leading-tight font-[640]">{c.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {([["Delivery", "transferDeduction"], ["New card", "issuance"], ["Load fee", "loadFee"], ["On the card", "cardCredit"]] as const).map(([label, key]) => (
              <tr key={key} className="border-t border-rule">
                <th scope="row" className="py-3.5 font-[380]">{label}</th>
                {columns.map((c) => <td key={c.name} className={`money py-3.5 pl-3 text-right ${c.out[key] === 0n ? "text-moss" : ""}`}>{formatUsdc(c.out[key])}</td>)}
              </tr>
            ))}
            <tr className="border-t-[3px] border-ink">
              <th scope="row" className="py-4 font-[640]">Left in her wallet</th>
              {columns.map((c) => <td key={c.name} className="money py-4 pl-3 text-right text-[1.1875rem] font-[700] tracking-[-0.04em] sm:text-[2.25rem]">{formatUsdc(c.out.walletAfterCard)}</td>)}
            </tr>
          </tbody>
        </table>
        <p className="mt-4 max-w-[80ch] text-[0.875rem] text-moss">Example delivery fee of 1.00 USDC, with 1 USDC taken as $1. Card prices are Vibed’s for an online virtual card: $10.05 once, then 3.8% plus $0.10 each time it’s loaded.</p>
      </section>

      <section className="bg-lime" aria-labelledby="pilot">
        <div className={`${wrap} grid gap-6 py-16 lg:grid-cols-2 lg:gap-16 lg:py-20`}>
          <h2 id="pilot" className="text-[clamp(2rem,4.4vw,3.5rem)]">It’s a pilot, on test networks</h2>
          <div className="grid content-start gap-4 sm:text-[1.0625rem]">
            <p>Payouts are built for Base Sepolia and Solana devnet, with Circle moving the USDC. Cards are built for Vibed’s sandbox. Test USDC never pays for a card.</p>
            <p>The question we’re asking: if people see both networks fairly, how many pick Solana so they can spend straight away?</p>
            <p><Link href="/impact" className="link inline-flex min-h-11 items-center">See the answer so far</Link></p>
          </div>
        </div>
      </section>
    </Page>
  );
}
