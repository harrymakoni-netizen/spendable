import { formatUsdc } from "@/domain/money";
import type { TimelineEntry } from "@/domain/timeline";
import { shorten } from "@/lib/api";
import { Timeline } from "../timeline";
import { TxLink, type Environment } from "./bits";

export function When({ iso }: { iso: string }) {
  // Shown in the reader’s own time zone, which the server doesn’t know.
  return <time dateTime={iso} suppressHydrationWarning>{new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>;
}

/** A payment’s history. Explorer links appear only for transactions we’ve checked on the network ourselves. */
export function ReceiptTimeline({ entries, environment, label }: { entries: TimelineEntry[]; environment: Environment; label: string }) {
  return (
    <Timeline
      label={label}
      steps={entries.map((e) => ({
        label: e.label,
        state: e.state,
        detail: (e.at || e.note || e.tx || e.micro) && (
          <>
            {(e.micro || e.at) && <p>{e.micro && <span className="money">{formatUsdc(BigInt(e.micro))} USDC{e.at ? ", " : ""}</span>}{e.at && <When iso={e.at} />}</p>}
            {e.note && <p>{e.note}</p>}
            {e.tx && (e.tx.verified
              ? <TxLink chain={e.tx.chain} hash={e.tx.hash} environment={environment} label={e.tx.chain === "base" ? "Base transaction" : "Solana transaction"} />
              : <p className="figures">Reported as {shorten(e.tx.hash)}</p>)}
          </>
        ),
      }))}
    />
  );
}
