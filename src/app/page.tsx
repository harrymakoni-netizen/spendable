import Link from "next/link";
import { Distribution } from "@/components/distribution";
import { Page } from "@/components/page";
import { Showcase } from "@/components/showcase";
import { formatUsdc, parseUsdc } from "@/domain/money";
import { computeOutcome, EXAMPLE_CARD_PRICING, EXAMPLE_SOLANA_TRANSFER_MICRO, type Outcome } from "@/domain/quote";
import { capabilities } from "@/server/capabilities";

const wrap = "mx-auto max-w-[84rem] px-4 sm:px-8";
const maya = (network: "base" | "solana", card?: "new" | "same") =>
  computeOutcome({
    network, gross: parseUsdc("360"), transferDeduction: EXAMPLE_SOLANA_TRANSFER_MICRO,
    card: card ? { creditCents: 10_000n, isNewCard: card === "new", pricing: EXAMPLE_CARD_PRICING } : null,
  }).outcome;
const cost = (o: Outcome) => o.transferDeduction + o.issuance + o.loadFee;
const columns = [
  { name: "Base", out: maya("base") },
  { name: "Solana", out: maya("solana") },
  { name: "$100 on a new card", out: maya("solana", "new") },
  { name: "$100 on it next time", out: maya("solana", "same") },
];
const rows: { label: string; value: (o: Outcome) => bigint; strong?: boolean }[] = [
  { label: "Delivery", value: (o) => o.transferDeduction },
  { label: "New card", value: (o) => o.issuance },
  { label: "Load fee", value: (o) => o.loadFee },
  { label: "Total cost", value: cost, strong: true },
  { label: "On the card", value: (o) => o.cardCredit },
];

export default async function Home() {
  const can = await capabilities();
  const [first, again] = [columns[2]!.out, columns[3]!.out];
  return (
    <Page bleed>
      <section aria-labelledby="headline">
        <div className={`${wrap} pt-6 pb-7 sm:pt-10 lg:pt-12 lg:pb-10`}>
          <h1 id="headline" className="text-[clamp(2.1rem,calc(1.15rem+4.9vw),5.25rem)]"><span className="whitespace-nowrap">One payday.</span> <span className="whitespace-nowrap">Everyone chooses.</span></h1>
          <div className="mt-4 grid gap-5 lg:mt-7 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-14">
            <p className="max-w-[54ch] text-[1.0625rem] text-moss sm:text-[1.1875rem]">Pay your team in USDC from Base. Each person can stay on Base or choose Solana and put some of their pay on a virtual card.</p>
            <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-[auto_auto] sm:justify-start">
              <div>
                <Link href="/demo" className="btn btn-primary w-full">Try a payday</Link>
                <p className="mt-1.5 text-center text-[0.875rem] text-moss">60-second example · No wallet needed</p>
              </div>
              <div>
                {can.payouts ? <Link href="/paydays/new" className="btn btn-secondary w-full">Create a payout</Link> : <Link href="/pilot" className="btn btn-secondary w-full">How the pilot works</Link>}
                <p className="mt-1.5 text-center text-[0.875rem] text-moss">{can.payouts ? "Pilot open, test networks only" : can.state === "unavailable" ? "Pilot not available right now" : "Pilot not connected yet"}</p>
              </div>
            </div>
          </div>
        </div>
        <Distribution />
      </section>

      <Showcase />

      <section className={`${wrap} py-20 lg:py-28`} aria-labelledby="costs">
        <h2 id="costs" className="text-[clamp(2rem,4.4vw,3.5rem)]">What 360 USDC turns into</h2>
        <p className="mt-4 max-w-[64ch] text-moss sm:text-[1.0625rem]">
          Maya sees every cost before she decides. Here, Base costs her nothing and Solana costs {formatUsdc(EXAMPLE_SOLANA_TRANSFER_MICRO)}. Putting $100 on a new card brings the total to {formatUsdc(cost(first))}. The same load next payday costs {formatUsdc(cost(again))}, because she already has the card.
        </p>
        <table className="mt-8 w-full border-collapse text-left text-[0.875rem] sm:text-[1.125rem]">
          <thead>
            <tr className="align-bottom">
              <th scope="col"><span className="sr-only">Item</span></th>
              {columns.map((c) => <th key={c.name} scope="col" className="w-[19%] pb-4 pl-2 text-right leading-tight font-[640] sm:pl-3">{c.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, value, strong }) => (
              <tr key={label} className={`border-t border-rule ${strong ? "font-[660]" : ""}`}>
                <th scope="row" className={`py-3.5 ${strong ? "font-[660]" : "font-[380]"}`}>{label}</th>
                {columns.map((c) => <td key={c.name} className={`money py-3.5 pl-2 text-right sm:pl-3 ${value(c.out) === 0n ? "text-moss" : ""}`}>{formatUsdc(value(c.out))}</td>)}
              </tr>
            ))}
            <tr className="border-t-[3px] border-ink">
              <th scope="row" className="py-4 pr-1 leading-tight font-[640]">Left in her wallet</th>
              {columns.map((c) => <td key={c.name} className="money py-4 pl-2 text-right text-[0.9375rem] font-[700] tracking-[-0.04em] sm:pl-3 sm:text-[2.1rem]">{formatUsdc(c.out.walletAfterCard)}</td>)}
            </tr>
          </tbody>
        </table>
        <p className="mt-4 max-w-[80ch] text-[0.875rem] text-moss">The delivery fee is an example, with 1 USDC taken as $1. In the pilot it comes live from Circle. Card prices are Vibed’s for an online virtual card: $10.05 once, then 3.8% plus $0.10 each time it’s loaded.</p>
      </section>

      <section className="bg-lime" aria-labelledby="pilot">
        <div className={`${wrap} grid gap-6 py-16 lg:grid-cols-2 lg:gap-16 lg:py-20`}>
          <h2 id="pilot" className="text-[clamp(2rem,4.4vw,3.5rem)]">Would people choose Solana?</h2>
          <div className="grid content-start gap-4 sm:text-[1.0625rem]">
            <p>That’s what the pilot asks. Everyone sees both networks with their full costs, and neither is picked for them. We count what they choose and publish it, including zeros.</p>
            <p>It runs on Base Sepolia, Solana devnet and Vibed’s sandbox, so no real money is involved.</p>
            <p className="flex flex-wrap gap-x-6">
              <Link href="/impact" className="link inline-flex min-h-11 items-center">See the answer so far</Link>
              <Link href="/pilot" className="link inline-flex min-h-11 items-center">How the pilot works</Link>
            </p>
          </div>
        </div>
      </section>
    </Page>
  );
}
