import Link from "next/link";
import { NETWORKS } from "@/config/networks";
import { shorten } from "@/lib/api";
import { Notice } from "../ui";

export type Environment = "testnet" | "local_stack";

/** Says plainly which kind of money this is. Shown on every live screen. */
export function EnvironmentNote({ environment }: { environment: Environment }) {
  return environment === "local_stack" ? (
    <Notice><strong className="font-semibold">Local stand-ins.</strong> These payments run on this computer only. Nothing here was checked by Circle, Solana or Vibed.</Notice>
  ) : (
    <Notice><strong className="font-semibold">Test networks.</strong> Base Sepolia and Solana devnet. This USDC has no value.</Notice>
  );
}

export function TxLink({ chain, hash, environment, label }: { chain: "base" | "solana"; hash: string; environment: Environment; label: string }) {
  if (environment !== "testnet") return <span className="figures text-[0.9375rem] text-moss">{label}: {shorten(hash)} (local, not on an explorer)</span>;
  return (
    <a className="link inline-flex min-h-11 items-center" href={NETWORKS[chain].explorerTx(hash)} target="_blank" rel="noreferrer noopener">
      {label}<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Shown instead of a live page this server can’t offer, whichever way someone got there. */
export function NotOpen({ what, state }: { what: "payouts" | "claim" | "card"; state: "demo_only" | "unavailable" }) {
  const title = state === "unavailable" ? "This isn’t available right now"
    : { payouts: "This site runs the example only", claim: "This invitation can’t be opened here", card: "Test cards aren’t switched on here" }[what];
  return (
    <div className="grid max-w-xl gap-5 pt-10">
      <h1 className="text-[clamp(1.8rem,5vw,2.6rem)]">{title}</h1>
      {state === "unavailable" ? (
        <p>We can’t reach the pilot’s records, so nothing can be created or changed. Payments already sent keep moving on their own networks. Try again in a few minutes.</p>
      ) : (
        <p>{what === "claim" ? "Test-network payments aren’t switched on for this site, so there’s nothing behind this link. Check the address with the person who sent it." : "Test-network payouts aren’t switched on for this site. The guided example shows the whole payday, and the pilot page explains how the real test works."}</p>
      )}
      <div className="grid gap-2 sm:flex">
        <Link href="/demo" className="btn btn-primary">Try a payday</Link>
        <Link href="/pilot" className="btn btn-secondary">How the pilot works</Link>
      </div>
    </div>
  );
}
