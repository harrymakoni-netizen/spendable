import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NotOpen } from "@/components/live/bits";
import { ClaimView } from "@/components/live/claim-view";
import { BindInvite } from "@/components/live/open-invite";
import { SignIn, SignOut } from "@/components/live/sign-in";
import { Page } from "@/components/page";
import { Usdc } from "@/components/ui";
import { env } from "@/config/env";
import { capabilities } from "@/server/capabilities";
import { getClaim, inviteHint, listClaims, needsClaiming } from "@/server/claims";
import { AppError } from "@/server/errors";
import { currentInviteId, currentPerson } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your payment", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function OpenClaim({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  const { state, cards } = await capabilities();
  if (state !== "open") return <Page narrow><NotOpen what="claim" state={state} /></Page>;
  const { payment } = await searchParams;
  const person = await currentPerson();
  const inviteId = await currentInviteId();

  if (!person) {
    const hint = inviteId ? await inviteHint(inviteId) : null;
    return (
      <Page narrow app>
        <div className="panel mt-8 grid gap-5">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Check it’s you</h1>
          <SignIn intro="Sign in with the email address your invitation was sent to. We’ll email you a code." emailHint={hint?.emailHint} local={env().AUTH_PROVIDER === "local"} />
        </div>
      </Page>
    );
  }

  if (payment && /^[0-9a-f-]{36}$/i.test(payment)) {
    const claim = await getClaim(person, payment).catch((error: unknown) => {
      if (error instanceof AppError && error.status === 404) return null;
      throw error;
    });
    if (!claim) redirect("/claim/open");
    return <Page narrow app><ClaimView initial={claim} cards={cards} origin={new URL(env().APP_ORIGIN).origin} /><div className="mt-4"><SignOut email={person.email} /></div></Page>;
  }

  const claims = await listClaims(person);
  const unclaimed = inviteId !== null && (await needsClaiming(inviteId, person));
  return (
    <Page narrow app>
      <div className="panel mt-8 grid gap-6">
        <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Your payments</h1>
        {unclaimed && <BindInvite email={person.email} />}
        {claims.length > 0 ? (
          <ul className="rows">
            {claims.map((c) => (
              <li key={c.id} className="">
                <Link href={`/claim/open?payment=${c.id}`} className="flex min-h-14 items-center justify-between gap-4">
                  <Usdc micro={BigInt(c.gross)} className="text-xl" /><span className="link">{c.received ? "Received" : "Open"}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          !unclaimed && <p>You don’t have any payments yet. Open the private link the sender gave you.</p>
        )}
        <SignOut email={person.email} />
      </div>
    </Page>
  );
}
