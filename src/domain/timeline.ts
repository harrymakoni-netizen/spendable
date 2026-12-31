import type { Network } from "./quote";
import type { AttemptState } from "./status";

/** A transaction we’ve checked ourselves can be linked. One that was only reported can’t. */
export type TimelineTx = { chain: Network; hash: string; verified: boolean };
export type TimelineEntry = { label: string; state: "done" | "now" | "next" | "problem"; at: string | null; note?: string; tx?: TimelineTx; micro?: string };

export type TimelineFacts = {
  chain: Network | null;
  agreedAt: string | null;
  minimumMicro: string | null;
  state: AttemptState | null;
  /** What a wallet told us. Not evidence. */
  reportedTx: string | null;
  forwardFailed: boolean;
  /** Times from the operation journal. */
  times: Partial<Record<"signature_requested" | "hash_reported" | "submitted" | "source_confirmed" | "attested" | "delivering" | "received" | "rejected" | "failed" | "needs_attention", string>>;
  /** Rows from chain_receipts, written only after our own check of the network. */
  source: { hash: string; at: string } | null;
  destination: { hash: string; at: string; micro: string } | null;
};

/** One payment’s history, from stored facts. Anything not yet proven is marked as such. */
export function buildTimeline(f: TimelineFacts): TimelineEntry[] {
  if (!f.chain || !f.agreedAt) return [];
  const steps: TimelineEntry[] = [{ label: "Agreed to a minimum", state: "done", at: f.agreedAt, ...(f.minimumMicro ? { micro: f.minimumMicro } : {}) }];
  const attempt = f.state && !["prepared", "released", "rejected"].includes(f.state) ? f.state : null;

  if (!attempt) return [...steps, { label: "Signed by the sender", state: "next", at: null }, ...networks(f, null)];
  const signed = f.times.hash_reported ?? f.times.submitted ?? f.source?.at ?? null;
  if (attempt === "signature_requested") {
    return [...steps, { label: "Sender’s wallet was opened", state: "problem", at: f.times.signature_requested ?? null, note: "We’re looking on Base for this payment. It can’t be sent again until we know." }, ...networks(f, null)];
  }
  steps.push({ label: "Signed by the sender", state: "done", at: signed });
  return [...steps, ...networks(f, attempt)];
}

function networks(f: TimelineFacts, attempt: AttemptState | null): TimelineEntry[] {
  const solana = f.chain === "solana";
  const base: TimelineEntry = f.source
    ? { label: "Confirmed on Base", state: "done", at: f.source.at, tx: { chain: "base", hash: f.source.hash, verified: true } }
    : attempt === "failed"
      ? { label: "Rejected by Base", state: "problem", at: f.times.failed ?? null, note: "No money moved. It can be tried again." }
      : attempt === "submitted"
        ? { label: "Confirmed on Base", state: "now", at: null, note: "Reported by the wallet. We haven’t checked it yet.", ...(f.reportedTx ? { tx: { chain: "base", hash: f.reportedTx, verified: false } as const } : {}) }
        : { label: "Confirmed on Base", state: attempt === "needs_attention" ? "problem" : "next", at: null };
  if (!solana) return [base];
  const attested = f.times.attested ?? null;
  const stuck = attempt === "needs_attention";
  return [
    base,
    { label: "Approved by Circle", state: attested || f.destination ? "done" : stuck ? "problem" : attempt === "source_confirmed" ? "now" : "next", at: attested },
    f.destination
      ? { label: "Confirmed on Solana", state: "done", at: f.destination.at, micro: f.destination.micro, tx: { chain: "solana", hash: f.destination.hash, verified: true } }
      : {
          label: "Confirmed on Solana", at: null,
          state: f.forwardFailed || stuck ? "problem" : attempt === "attested" || attempt === "delivering" ? "now" : "next",
          ...(f.forwardFailed ? { note: "Circle couldn’t deliver it. The money is safe and can still be delivered once." } : stuck ? { note: "A person needs to look at this. Don’t send it again." } : {}),
        },
  ];
}
