import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { capabilities } from "@/server/capabilities";

export const metadata: Metadata = { title: "How the pilot works", description: "How a real test payday runs on Base Sepolia, Solana devnet and Vibed’s sandbox, and what’s switched on today." };

const STEPS = [
  ["The lead makes a payday", "Up to five people, with shares that add up exactly. Each person gets their own private link, tied to their email address."],
  ["Each person decides alone", "They sign in, see both networks with live costs, and pick one. Neither is chosen for them. Signing a message shows the wallet is theirs."],
  ["They agree to a minimum", "If the delivery fee later pushes their amount below it, the lead can’t pay until they say yes again."],
  ["The lead signs each payment", "Every address, amount and fee is shown first. Payments are separate, so one can fail and be retried alone."],
  ["Spendable checks the networks", "A payment only counts as received once we’ve found it, final, in the right wallet, for the right amount."],
  ["A card, for anyone who wants one", "People paid on Solana can try a card order in Vibed’s sandbox. It’s a separate test, and the USDC they received never pays for it."],
] as const;

export default async function PilotPage() {
  const can = await capabilities();
  const off = can.state === "unavailable" ? "Not available right now" : "Not connected yet";
  const rows = [
    ["Guided example", true, "On", "Made-up numbers. Nothing leaves your browser."],
    ["Test-network payouts", can.payouts, can.payouts ? "On, for invited testers" : off, can.environment === "local_stack" ? "Local stand-ins on one computer, not public networks." : "Base Sepolia and Solana devnet. The USDC has no value."],
    ["Sandbox cards", can.cards, can.cards ? "On" : off, "Pretend cards from Vibed’s sandbox. Payouts work without them."],
    ["Real money", false, "Not in this version", "There’s no setting that turns it on."],
  ] as const;
  return (
    <Page>
      <div className="max-w-[60rem] pt-8 sm:pt-14">
        <h1 className="text-[clamp(2.4rem,6vw,4.75rem)]">How the pilot works</h1>
        <p className="mt-4 max-w-[60ch] text-[1.125rem] text-moss">The example shows the idea with made-up numbers. The pilot runs the same payday with real wallets, on networks where the money is only for testing.</p>

        <h2 className="mt-12 text-2xl">What’s switched on here</h2>
        <dl className="mt-3 rows">
          {rows.map(([name, on, status, note]) => (
            <div key={name} className="grid gap-x-6 py-4 sm:grid-cols-[14rem_1fr]">
              <dt className="font-[640]">{name}</dt>
              <dd>
                <span className="inline-flex items-center gap-2 font-[560]">
                  <svg aria-hidden="true" viewBox="0 0 18 12" className="h-3"><path d="M7 1h9.5l-5.8 10H1.5z" className={on ? "fill-lime" : "fill-white"} stroke="currentColor" strokeWidth="1.5" /></svg>
                  {status}
                </span>
                <span className="block text-[0.9375rem] text-moss">{note}</span>
              </dd>
            </div>
          ))}
        </dl>

        <h2 className="mt-14 text-2xl">A test payday, start to finish</h2>
        <ol className="mt-4 grid gap-x-12 gap-y-7 sm:grid-cols-2">
          {STEPS.map(([title, body], i) => (
            <li key={title}>
              <h3 className="text-lg tracking-[-0.02em]!">{i + 1}. {title}</h3>
              <p className="mt-1 max-w-[48ch] text-moss">{body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-14 flex flex-wrap gap-2">
          {can.payouts && <Link href="/paydays/new" className="btn btn-primary">Create a payout</Link>}
          <Link href="/demo" className={`btn ${can.payouts ? "btn-secondary" : "btn-primary"}`}>Try a payday</Link>
          <Link href="/verify" className="btn btn-secondary">See how to verify it</Link>
        </div>
      </div>
    </Page>
  );
}
