import type { Metadata } from "next";
import { OpenInvite } from "@/components/live/open-invite";
import { NotOpen } from "@/components/live/bits";
import { Page } from "@/components/page";
import { capabilities } from "@/server/capabilities";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "A payment invitation", description: "Private invitation.", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Reads nothing about the invitation, so this page looks the same for every link. */
export default async function ClaimPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { state } = await capabilities();
  return (
    <Page narrow app>
      {state === "open" ? (
        <div className="panel mt-8">
          <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">Someone wants to pay you</h1>
          <p className="mt-4 max-w-[52ch]">Open the invitation, then sign in with the email address it was sent to. After that you’ll see the amount and choose where to receive it.</p>
          <OpenInvite token={token} />
        </div>
      ) : (
        <NotOpen what="claim" state={state} />
      )}
    </Page>
  );
}
