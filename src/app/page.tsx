import Link from "next/link";
import { HomePreview } from "@/components/home-preview";
import { Page } from "@/components/ui";

export default function Home() {
  return (
    <Page>
      <section className="grid gap-x-14 gap-y-9 pt-9 sm:pt-14 lg:grid-cols-[1.02fr_1fr] lg:items-start lg:pt-20">
        <div>
          <h1 className="text-[clamp(2.15rem,5.2vw,3.6rem)]">Pay your team from Base. Let each person choose where to receive it.</h1>
          <p className="mt-5 max-w-[52ch] text-[1.125rem] text-moss">
            Your client pays in USDC on Base, same as always. Everyone on your team gets a private link, sees what they’ll receive, and picks Base or Solana.
            On Solana, they can put some of it on a virtual card.
          </p>
          <div className="mt-7 grid gap-3 sm:flex">
            <Link href="/demo" className="btn btn-primary">Try a payday</Link>
            <Link href="/paydays/new" className="btn btn-secondary">Create a payout</Link>
          </div>
          <p className="mt-4 max-w-[52ch] text-[0.9375rem] text-moss">
            The example takes about a minute and needs no wallet or email. Creating a payout uses test networks and is open to invited testers.
          </p>
        </div>
        <HomePreview />
      </section>

      <section className="mt-20 sm:mt-28" aria-labelledby="how">
        <h2 id="how" className="max-w-[22ch] text-[clamp(1.6rem,3.4vw,2.4rem)]">What each person has to do</h2>
        <div className="mt-8 grid gap-10 md:grid-cols-3 md:gap-8">
          {[
            ["Your client", "Nothing new. They pay your usual Base wallet in USDC and never hear about any of this."],
            ["You", "Split the total, send each person their link, then review every address, amount and fee before you sign from your own wallet."],
            ["Your teammate", "Choose a network, confirm the wallet is theirs, and agree to the least they’ll receive. If the fee rises past that, you can’t pay until they agree again."],
          ].map(([who, what]) => (
            <div key={who} className="border-t-[1.5px] border-ink pt-4">
              <h3 className="text-xl">{who}</h3>
              <p className="mt-2 text-moss">{what}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-20 sm:mt-28 md:grid md:grid-cols-[1fr_1.4fr] md:gap-14" aria-labelledby="status">
        <h2 id="status" className="text-[clamp(1.6rem,3.4vw,2.4rem)]">Where the pilot stands</h2>
        <div className="mt-5 grid gap-4 md:mt-1">
          <p>
            Payouts are built for Base Sepolia and Solana devnet, using Circle’s transfer protocol for USDC. Cards are built for the Vibed sandbox. The two are
            tested separately: test USDC never pays for a sandbox card.
          </p>
          <p>
            We think being able to spend some earnings right away will lead people to choose Solana for themselves. We’ll know by counting who picks it when both
            networks are shown with their full costs.
          </p>
          <p>
            <Link href="/impact" className="link">See activity so far</Link>
          </p>
        </div>
      </section>
    </Page>
  );
}
