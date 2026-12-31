import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { When } from "@/components/live/receipt-timeline";
import { Page } from "@/components/page";
import { Ledger, Notice, Usdc } from "@/components/ui";
import { SMALLEST_GROUP } from "@/domain/suppress";
import { capabilities } from "@/server/capabilities";
import { getImpact, type Impact } from "@/server/impact";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity so far", description: "How many people chose Solana when shown both networks with their full costs, and how to check it." };

const show = (value: number | null, unit?: (n: number) => ReactNode) => (value === null ? <span className="text-moss">Too few to show</span> : <span className="figures">{unit ? unit(value) : value}</span>);

function headline(impact: Impact | null, connected: boolean, local: boolean): string {
  if (!connected) return "Pilot not connected";
  if (!impact) return "Activity can’t be loaded right now";
  if (local) return "Local test run";
  if (impact.decisions === 0) return "Nobody has chosen yet";
  if (impact.decisions === null) return "The pilot has just started";
  return impact.choseSolana === null ? `${impact.decisions} people have chosen so far` : `${impact.choseSolana} of ${impact.decisions} people chose Solana`;
}

export default async function ImpactPage() {
  const can = await capabilities();
  const connected = can.state !== "demo_only";
  let impact: Impact | null = null;
  if (can.state === "open") {
    impact = await getImpact().catch((error: unknown) => {
      log("error", "impact_unavailable", { error });
      return null;
    });
  }
  const local = impact?.environment === "local_stack";
  const share = impact?.decisions && impact.choseSolana !== null ? Math.round((impact.choseSolana / impact.decisions) * 100) : null;

  return (
    <Page>
      <div className="max-w-[56rem] pt-8 sm:pt-14">
        <h1 className="text-[clamp(2.4rem,6vw,4.75rem)]">{headline(impact, connected, local)}</h1>
        <p className="mt-4 max-w-[62ch] text-[1.125rem] text-moss">
          {!connected
            ? "This site runs the guided example only, so there are no figures here. That isn’t the same as zero: nothing has been counted."
            : !impact
              ? "The records are safe, but this page couldn’t reach them. Refresh in a minute."
              : "People who saw both networks with their full costs and picked one for a test payment. The guided example is never included."}
        </p>
        {local && <div className="mt-6"><Notice tone="problem">These figures come from local stand-ins on one computer. They aren’t evidence of anything on a public network.</Notice></div>}
        {impact && (
          <p className="mt-3 text-[0.9375rem] text-moss">
            {impact.since ? <>From the first invitation, <When iso={impact.since} />, until <When iso={impact.asOf} />.</> : <>Checked <When iso={impact.asOf} />. No invitations yet.</>}
          </p>
        )}

        <div className="mt-10 grid gap-4">
          <section aria-labelledby="example" className="rounded-lg border-2 border-dashed border-field p-5 sm:p-7">
            <h2 id="example" className="text-2xl">Guided example</h2>
            <p className="mt-1 max-w-[62ch]">Made-up people and made-up numbers, kept in each visitor’s browser. It’s never counted anywhere, however often it’s played or restarted.</p>
          </section>

          <section aria-labelledby="payments" className="rounded-lg bg-mist p-5 sm:p-7">
            <h2 id="payments" className="text-2xl">{local ? "Local payments" : "Test network payments"}</h2>
            <p className="mt-1 text-moss">{local ? "Local chain and local stand-ins." : "Base Sepolia and Solana devnet. Test USDC has no value."}</p>
            {impact ? (
              <div className="mt-5">
                <Ledger rows={[
                  { label: "People invited", value: show(impact.invited), note: "Different email addresses with a private link." },
                  { label: "People who chose and agreed", value: show(impact.decisions), note: "Counted once each, ever, by their first decision." },
                  { label: "Chose Solana", value: show(impact.choseSolana, (n) => <>{n}{share !== null && <span className="text-moss"> of {impact.decisions}, {share}%</span>}</>), note: "By that first decision." },
                  { label: "Paid on Base", value: show(impact.settledBase), note: "Different people, with a transaction we checked ourselves." },
                  { label: "Paid on Solana", value: show(impact.settledSolana), note: "Different people, with a final delivery we checked ourselves." },
                  { label: "Test USDC received on Solana", value: impact.netSolanaMicro === null ? show(null) : <>{impact.netSolanaMicro > 0n && "at least "}<Usdc micro={impact.netSolanaMicro} /></>, note: "After delivery fees, rounded down to the nearest 50." },
                  { label: "Teams with more than one payday", value: show(impact.repeatTeams), note: "At least one payment received on each." },
                  { label: "Typical time to decide", value: impact.medianMinutes === null ? <span className="text-moss">Not enough data</span> : `${impact.medianMinutes} min`, note: "Median, from opening the link to agreeing." },
                ]} />
              </div>
            ) : <p className="mt-4 font-[620]">{connected ? "Not available right now" : "Pilot not connected"}</p>}
          </section>

          <p className="mx-auto max-w-[46ch] py-1 text-center text-[0.9375rem] font-[560]">No money crosses this line. The USDC above never pays for the cards below.</p>

          <section aria-labelledby="cards" className="rounded-lg bg-mist p-5 sm:p-7">
            <h2 id="cards" className="text-2xl">{local ? "Local card stand-in" : "Vibed sandbox card orders"}</h2>
            <p className="mt-1 text-moss">{local ? "Simulated on this computer, not by Vibed." : "Simulated by Vibed. No real cards and no real payments."}</p>
            {impact ? (
              <div className="mt-5"><Ledger rows={[{ label: "People who finished an order", value: show(impact.cardOrders), note: "Only people who had already received a payment on Solana." }]} /></div>
            ) : <p className="mt-4 font-[620]">{connected ? "Not available right now" : "Pilot not connected"}</p>}
          </section>

          <section aria-labelledby="real" className="px-5 py-3 sm:px-7">
            <h2 id="real" className="text-2xl">Real money</h2>
            <p className="mt-1">None. This version can’t use mainnet.</p>
          </section>
        </div>

        <section className="mt-12" aria-labelledby="verify">
          <h2 id="verify" className="text-[clamp(1.75rem,4vw,2.5rem)]">How to verify</h2>
          <p className="mt-2 max-w-[62ch]">These are our own figures, so don’t take our word for them. The verification page has demonstration payments with both explorer links, and says what each one does and doesn’t prove.</p>
          <div className="mt-5"><Link href="/verify" className="btn btn-primary">Check it yourself</Link></div>
        </section>

        <section className="mt-12" aria-labelledby="method">
          <h2 id="method" className="text-2xl">How we count</h2>
          <ul className="mt-3 grid max-w-[68ch] list-disc gap-2 pl-5">
            <li>We leave out our own accounts and anything they run, automated tests, people paying themselves or their own team, and links that were opened but never decided.</li>
            <li>Choosing again, pressing twice, or a repeated message from a provider never adds to a figure.</li>
            <li>A new wallet isn’t counted as a new Solana user. We can’t know that.</li>
            <li>A figure is hidden if it covers fewer than {SMALLEST_GROUP} people, or if subtracting it from another figure would reveal a group that small.</li>
            <li>We never publish names, wallets, emails or amounts for anyone in the pilot.</li>
          </ul>
        </section>
      </div>
    </Page>
  );
}
