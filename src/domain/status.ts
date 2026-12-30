/** One word for where a person’s payment is, worked out from stored facts. */
export type PaymentStatus =
  | "not_invited"
  | "invited"
  | "viewed"
  | "selected"
  | "verified"
  | "awaiting_signature"
  | "in_progress"
  | "received"
  | "expired"
  | "needs_attention";

export type AttemptState =
  | "prepared"
  | "signature_requested"
  | "submitted"
  | "source_confirmed"
  | "attested"
  | "delivering"
  | "received"
  | "rejected"
  | "released"
  | "failed"
  | "needs_attention";

export type StatusFacts = {
  received: boolean;
  attention: string | null;
  attemptState: AttemptState | null;
  locked: boolean;
  agreedCurrent: boolean;
  hasChoice: boolean;
  invite: { expired: boolean; opened: boolean; claimed: boolean } | null;
};

export function paymentStatus(facts: StatusFacts): PaymentStatus {
  if (facts.received || facts.attemptState === "received") return "received";
  if (facts.attemptState === "needs_attention" || facts.attention) return "needs_attention";
  switch (facts.attemptState) {
    case "submitted":
    case "source_confirmed":
    case "attested":
    case "delivering":
      return "in_progress";
    case "prepared":
    case "signature_requested":
      return "awaiting_signature";
    default:
  }
  if (facts.locked) return "awaiting_signature";
  if (facts.agreedCurrent) return "verified";
  if (facts.hasChoice) return "selected";
  if (!facts.invite) return "not_invited";
  // A claimed link has done its job. Its expiry no longer matters.
  if (facts.invite.expired && !facts.invite.claimed) return "expired";
  if (facts.invite.opened) return "viewed";
  return "invited";
}

export const STATUS_LABEL: Record<PaymentStatus, string> = {
  not_invited: "Not invited yet",
  invited: "Invited",
  viewed: "Opened the link",
  selected: "Chose a network",
  verified: "Ready to pay",
  awaiting_signature: "Waiting for your signature",
  in_progress: "On its way",
  received: "Received",
  expired: "Link expired",
  needs_attention: "Needs attention",
};

/** What the lead sees while a payment moves, in plain words. */
export function progressText(state: AttemptState, chain: "base" | "solana", forwardState?: string | null): string {
  switch (state) {
    case "prepared":
      return "Ready for your wallet.";
    case "signature_requested":
      return "Your wallet was opened. We’re checking Base for the payment before anything else can be sent.";
    case "submitted":
      return "Sent. Waiting for Base to confirm it.";
    case "source_confirmed":
      return chain === "solana"
        ? "Base confirmed the payment. Waiting for Circle to approve delivery."
        : "Base confirmed the payment.";
    case "attested":
      return forwardState === "failed"
        ? "Circle approved this but couldn’t deliver it. The money is safe and can still be delivered. Don’t send it again."
        : "Circle approved delivery. Waiting for Solana.";
    case "delivering":
      return "Delivered on Solana. Waiting for it to become final.";
    case "received":
      return "Received and checked on the network.";
    case "rejected":
      return "You declined this in your wallet. Nothing was sent.";
    case "released":
      return "Cancelled. Nothing was sent.";
    case "failed":
      return "Base rejected the transaction. No USDC moved. You can try again.";
    case "needs_attention":
      return "This needs a person to look at it. Don’t send it again.";
  }
}
