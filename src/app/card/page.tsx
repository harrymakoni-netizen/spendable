import type { Metadata } from "next";
import Link from "next/link";
import { NotOpen } from "@/components/live/bits";
import { CardView } from "@/components/live/card-view";
import { SignIn, SignOut } from "@/components/live/sign-in";
import { Page } from "@/components/page";
import { env } from "@/config/env";
import { toJson } from "@/lib/api";
import { capabilities } from "@/server/capabilities";
import { getCardPage } from "@/server/cards";
import { AppError } from "@/server/errors";
import { currentPerson } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your virtual card", robots: { index: false }, referrer: "no-referrer" };

export default async function CardPage() {
  const { state } = await capabilities();
  if (state !== "open") return <Page><NotOpen what="card" state={state} /></Page>;
  const person = await currentPerson();
  if (!person) {
    return (
      <Page narrow app>
        <div className="panel mt-8 grid gap-5">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Your virtual card</h1>
          <SignIn intro="Only you can see your card. Sign in with the email address you were paid at." local={env().AUTH_PROVIDER === "local"} />
        </div>
      </Page>
    );
  }
  const data = await getCardPage(person).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "NO_CARD_YET") return null;
    throw error;
  });
  if (!data) {
    return (
      <Page narrow app>
        <div className="panel mt-8 grid gap-5">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">No card yet</h1>
          <p>This page opens once a payment to you on Solana has arrived and been checked. Cards aren’t available for payments on Base.</p>
          <div><Link href="/claim/open" className="btn btn-primary">See your payments</Link></div>
          <SignOut email={person.email} />
        </div>
      </Page>
    );
  }
  return <Page app><CardView initial={toJson(data)} /><div className="mt-8"><SignOut email={person.email} /></div></Page>;
}
