import type { Metadata } from "next";
import Link from "next/link";
import { ReceiptTimeline, When } from "@/components/live/receipt-timeline";
import { Page } from "@/components/page";
import { NetworkMark, Notice, Usd, Usdc } from "@/components/ui";
import { NETWORKS } from "@/config/networks";
import { capabilities } from "@/server/capabilities";
import { log } from "@/server/log";
import { getProof, type Proof } from "@/server/proof";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check it yourself", description: "Demonstration payments and card orders you can check on public explorers, with what each one proves." };

export default async function VerifyPage() {
  const can = await capabilities();
  let proof: Proof | null = null;
  if (can.state === "open") proof = await getProof().catch((error: unknown) => { log("error", "proof_unavailable", { error }); return null; });
  const local = proof?.environment === "local_stack";
  const none = can.state === "demo_only" ? "Pilot not connected, so there’s nothing to check here yet." : proof ? "No demonstration has been published yet." : "Not available right now. Try again in a minute.";

  return (
    <Page>
      <div className="max-w-[60rem] pt-8 sm:pt-14">
        <h1 className="text-[clamp(2.4rem,6vw,4.75rem)]">Check it yourself</h1>
        <p className="mt-4 max-w-[62ch] text-[1.125rem] text-moss">This page shows only our own demonstration accounts, once they’ve agreed to it. They’re not users, and they’re never in the activity figures.</p>
        {local && <div className="mt-6"><Notice tone="problem">Local simulation. These ran against stand-ins on one computer, so there are no explorer links and nothing here proves a public payment.</Notice></div>}

        <section className="mt-12" aria-labelledby="route">
          <h2 id="route" className="text-[clamp(1.75rem,4vw,2.5rem)]">1. {local ? "Local payments" : "Test network payments"}</h2>
          <p className="mt-2 max-w-[62ch]">The route is test USDC on {NETWORKS.base.testnetLabel}, through Circle’s transfer service, to {NETWORKS.solana.testnetLabel}. Payments to Base stay on {NETWORKS.base.testnetLabel}.</p>
          {proof && proof.payments.length > 0 ? (
            <ul className="mt-5 grid gap-4 md:grid-cols-2">
              {proof.payments.map((p, i) => (
                <li key={i} className="rounded-lg bg-mist p-5 sm:p-6" data-testid="proof-payment">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <h3 className="text-xl"><Usdc micro={BigInt(p.net)} /></h3>
                    <NetworkMark network={p.chain} />
                  </div>
                  <p className="mb-5 text-[0.9375rem] text-moss">received from <Usdc micro={BigInt(p.gross)} />, after <Usdc micro={BigInt(p.gross) - BigInt(p.net)} /> delivery</p>
                  <ReceiptTimeline entries={p.timeline} environment={proof.environment} label={`Payment ${i + 1} history`} />
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 rounded-lg border-2 border-dashed border-field p-5 font-[620]">{none}</p>}
          <h3 className="mt-7 text-lg">What to look for</h3>
          <ol className="mt-2 grid max-w-[66ch] list-decimal gap-2 pl-5">
            <li>Open the Base transaction. It should burn the first amount through Circle’s contract, <span className="figures block break-all">{NETWORKS.base.tokenMessengerV2}</span></li>
            <li>Open the Solana transaction. It should show the second amount arriving in one USDC account, marked finalised.</li>
            <li>The difference is the delivery fee. If a link is missing, we haven’t checked that step, so don’t count it.</li>
          </ol>
        </section>

        <p className="my-10 rounded-lg bg-ink px-5 py-5 font-[560] text-white sm:px-7">The proof stops here and a different one starts. {local ? "Both halves ran on this computer." : "The payments above are on public test networks. The card orders below are Vibed’s simulation."} The USDC above didn’t pay for the cards below.</p>

        <section aria-labelledby="orders">
          <h2 id="orders" className="text-[clamp(1.75rem,4vw,2.5rem)]">2. {local ? "Local card stand-in" : "Vibed sandbox orders"}</h2>
          <p className="mt-2 max-w-[62ch]">Vibed’s sandbox has no public explorer, so this is what our server recorded. You can’t check it from outside. References are left out.</p>
          {proof && proof.orders.length > 0 ? (
            <ul className="mt-5 grid gap-4 md:grid-cols-2">
              {proof.orders.map((o, i) => (
                <li key={i} className="rounded-lg bg-mist p-5 sm:p-6" data-testid="proof-order">
                  <h3 className="text-xl">{o.purpose === "card" ? "New card" : "Same card, loaded again"}, <Usd cents={BigInt(o.creditCents)} /></h3>
                  <ol className="mt-3 grid gap-2.5 text-[0.9375rem]">
                    {o.events.map((e, j) => <li key={j}><span className="block font-[560]">{e.text}</span><span className="text-moss"><When iso={e.at} /></span></li>)}
                  </ol>
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 rounded-lg border-2 border-dashed border-field p-5 font-[620]">{none}</p>}
        </section>

        <section className="mt-14" aria-labelledby="code">
          <h2 id="code" className="text-[clamp(1.75rem,4vw,2.5rem)]">3. The code</h2>
          <p className="mt-2 max-w-[62ch]">It’s all public, including the tests. BUILD_STATUS.md says which parts have run against the real services and which have only run against stand-ins.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <a href="https://github.com/harrymakoni-netizen/spendable" className="btn btn-primary" rel="noreferrer">Read the code</a>
            <Link href="/impact" className="btn btn-secondary">Back to activity</Link>
          </div>
        </section>
      </div>
    </Page>
  );
}
