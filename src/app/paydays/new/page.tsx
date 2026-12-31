import type { Metadata } from "next";
import Link from "next/link";
import { NotOpen } from "@/components/live/bits";
import { NewPayday } from "@/components/live/new-payday";
import { SignIn, SignOut } from "@/components/live/sign-in";
import { Page } from "@/components/page";
import { Notice, Usdc } from "@/components/ui";
import { env } from "@/config/env";
import { capabilities } from "@/server/capabilities";
import { listPaydays } from "@/server/paydays";
import { currentPerson } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create a payout", robots: { index: false } };

export default async function NewPaydayPage() {
  const { state } = await capabilities();
  if (state !== "open") return <Page><NotOpen what="payouts" state={state} /></Page>;
  const person = await currentPerson();
  if (!person) {
    return (
      <Page narrow app>
        <div className="panel mt-8 grid gap-5">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Create a payout</h1>
          <SignIn intro="This pilot runs on test networks and is open to invited testers. Sign in with the email address you were approved with." local={env().AUTH_PROVIDER === "local"} />
          <p className="text-moss">Not a tester? <Link href="/demo" className="link">Try the example</Link> instead.</p>
        </div>
      </Page>
    );
  }
  if (!person.canLead) {
    return (
      <Page narrow app>
        <div className="panel mt-8 grid gap-5">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Create a payout</h1>
          <Notice>Your email isn’t on the tester list, so you can’t create payouts yet. If someone invited you to receive one, <Link href="/claim/open" className="link">see your payments</Link>.</Notice>
          <SignOut email={person.email} />
        </div>
      </Page>
    );
  }
  const { paydays, templates } = await listPaydays(person);
  return (
    <Page app>
      <div className="mx-auto max-w-[56rem] pt-10">
        <h1 className="text-[clamp(1.9rem,6vw,3rem)]">Create a payout</h1>
        <p className="mt-3 max-w-[60ch] text-moss">Nothing is sent when you create this. You’ll get a private link for each person, and you pay once they’ve chosen.</p>
        <div className="mt-8"><NewPayday templates={templates} /></div>
        {paydays.length > 0 && (
          <section className="mt-14" aria-labelledby="recent">
            <h2 id="recent" className="text-2xl">Your paydays</h2>
            <ul className="mt-3 rows">
              {paydays.map((p) => (
                <li key={p.id} className="">
                  <Link href={`/paydays/${p.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-2">
                    <span className="link">{p.title}</span>
                    <span className="flex items-baseline gap-4"><span className="text-[0.9375rem] text-moss">{p.received} of {p.people} received</span><Usdc micro={BigInt(p.total_micro)} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="mt-8"><SignOut email={person.email} /></div>
      </div>
    </Page>
  );
}
