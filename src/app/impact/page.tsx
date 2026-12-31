import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { Ledger, Notice, Usdc } from "@/components/ui";
import { isIntegration } from "@/config/env";
import { getImpact, SMALLEST_GROUP, type Count, type Impact } from "@/server/impact";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity so far", description: "How many people chose Solana when shown both networks with their full costs, and what was checked on each network." };

const EMPTY: Omit<Impact, "environment"> = {
  invited: { value: 0, withheld: false }, decisions: { value: 0, withheld: false }, choseSolana: { value: 0, withheld: false },
  settledBase: { value: 0, withheld: false }, settledSolana: { value: 0, withheld: false }, netSolanaMicro: "0",
  cardOrders: { value: 0, withheld: false }, repeatTeams: { value: 0, withheld: false }, medianMinutesToDecide: null,
};

const show = (count: Count) => <span className="figures">{count.withheld ? `Fewer than ${SMALLEST_GROUP}` : count.value}</span>;

export default async function ImpactPage() {
  let impact: Impact | null = null;
  let broken = false;
  if (isIntegration()) {
    try {
      impact = await getImpact();
    } catch (error) {
      log("error", "impact_unavailable", { error });
      broken = true;
    }
  }
  const local = impact?.environment === "local_stack";
  const data = impact ?? EMPTY;
  const known = !data.decisions.withheld && !data.choseSolana.withheld;
  const share = known && data.decisions.value > 0 ? Math.round((data.choseSolana.value / data.decisions.value) * 100) : null;
  const card = <T extends string | null>(micro: T) => (micro === null ? <span>Withheld</span> : <Usdc micro={BigInt(micro)} />);

  return (
    <Page>
      <div className="max-w-[56rem] pt-8 sm:pt-14">
        <h1 className="text-[clamp(2.4rem,6vw,4.75rem)]">
          {broken ? "Activity can’t be loaded right now" : local ? "Local test run" : data.decisions.value === 0 ? "Nobody has made a real choice yet" : data.decisions.withheld ? "The pilot has just started" : known ? `${data.choseSolana.value} of ${data.decisions.value} people chose Solana` : `${data.decisions.value} people have chosen so far`}
        </h1>
        <p className="mt-4 max-w-[62ch] text-[1.125rem] text-moss">
          {broken
            ? "The figures are safe, but this page couldn’t reach them. Refresh in a minute."
            : "This page counts people who saw both networks with their full costs and picked one for a real test payment. The guided example is never included."}
        </p>

        {!broken && (
          <>
            {local && <div className="mt-6"><Notice tone="problem">These figures come from local stand-ins on one computer. They aren’t evidence of anything on a public network.</Notice></div>}
            {!impact && <div className="mt-6"><Notice>This site runs the guided example only, so there’s nothing to count yet.</Notice></div>}

            <h2 className="mt-10 text-2xl">{local ? "Local payments" : "Test network payments"}</h2>
            <p className="mt-1 text-moss">{local ? "Local chain and local stand-ins" : "Base Sepolia and Solana devnet. Counted only after we check the transaction ourselves."}</p>
            <div className="mt-3">
              <Ledger rows={[
                { label: "People invited", value: show(data.invited) },
                { label: "People who chose and agreed", value: show(data.decisions), note: "Counted once each, by their first decision." },
                { label: "Chose Solana", value: <>{show(data.choseSolana)}{share !== null && <span className="text-moss"> ({share}%)</span>}</>, note: "Out of people who chose and agreed." },
                { label: "Paid on Base", value: show(data.settledBase) },
                { label: "Paid on Solana", value: show(data.settledSolana) },
                { label: "Net USDC received on Solana", value: card(data.netSolanaMicro), note: "After delivery fees. Test USDC has no value." },
                { label: "Teams that ran more than one payday", value: show(data.repeatTeams) },
                { label: "Typical time to decide", value: data.medianMinutesToDecide === null ? "Not enough data" : `${data.medianMinutesToDecide} min`, note: "Median, from opening the link to agreeing." },
              ]} />
            </div>

            <h2 className="mt-10 text-2xl">{local ? "Local card stand-in" : "Vibed sandbox"}</h2>
            <p className="mt-1 text-moss">Simulated card orders. They’re never paid with the test USDC above.</p>
            <div className="mt-3"><Ledger rows={[{ label: "People who completed a card order", value: show(data.cardOrders), note: "Only people who first received a payment on Solana." }]} /></div>

            <h2 className="mt-10 text-2xl">Real money</h2>
            <p className="mt-2">None. This version can’t use mainnet.</p>
          </>
        )}

        <section className="mt-14 rounded-lg bg-mist p-6 sm:p-8" aria-labelledby="method">
          <h2 id="method" className="text-2xl">How we count</h2>
          <ul className="mt-3 grid list-disc gap-2 pl-5">
            <li>We leave out our own accounts, automated tests, leads who pay themselves, and opened links where nobody chose.</li>
            <li>A new wallet address on its own doesn’t count as a new Solana user.</li>
            <li>Groups of one to four appear as “Fewer than {SMALLEST_GROUP}”, so a figure can’t point to one person.</li>
            <li>We never publish names, wallets or amounts for individual people.</li>
          </ul>
        </section>
        <div className="mt-8"><Link href="/demo" className="btn btn-primary">Try a payday</Link></div>
      </div>
    </Page>
  );
}
