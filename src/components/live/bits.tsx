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

export function DemoOnly({ what }: { what: string }) {
  return (
    <div className="grid max-w-xl gap-5 pt-10">
      <h1 className="text-[clamp(1.8rem,5vw,2.6rem)]">{what} isn’t open on this site yet</h1>
      <p>Test-network payouts need a database, sign-in and provider keys, and this server doesn’t have them set up. The guided example works without any of that.</p>
      <div><Link href="/demo" className="btn btn-primary">Try a payday</Link></div>
    </div>
  );
}
