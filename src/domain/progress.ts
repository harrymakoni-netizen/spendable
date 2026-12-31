import type { Network } from "./quote";
import type { AttemptState } from "./status";

/**
 * Where one payment is. Every title, explanation, button and screen reader
 * announcement is worked out from this one value, for the example and for real
 * test payments alike, so two parts of a screen can’t disagree.
 */
export type PaymentStage =
  | "undecided" // the recipient hasn’t chosen
  | "with_sender" // chosen and agreed, waiting for the sender
  | "paused" // the fee moved past what the recipient agreed to
  | "signing" // the sender’s wallet is open
  | "submitted" // sent on Base, not confirmed
  | "confirming" // confirmed on Base, not yet safe to call received
  | "received"
  | "failed" // definitely didn’t happen
  | "unknown"; // might have happened, so nobody may send again

/** Has any money moved? Null means we honestly don’t know. */
export const MOVED: Record<PaymentStage, boolean | null> = {
  undecided: false, with_sender: false, paused: false, signing: false, submitted: true, confirming: true, received: true, failed: false, unknown: null,
};

/** Between the sender’s approval and a final answer. */
export const IN_FLIGHT: readonly PaymentStage[] = ["signing", "submitted", "confirming"];

export type StageText = { title: string; body: string };

export function recipientText(stage: PaymentStage, chain: Network | null): StageText {
  switch (stage) {
    case "undecided":
      return { title: "Choose where to receive it", body: "Nothing has been sent yet." };
    case "with_sender":
      return { title: "Your choice is with the sender", body: "Nothing has been sent yet. You can still change your mind." };
    case "paused":
      return { title: "The delivery fee went up", body: "Nothing has been sent yet. The sender can’t pay you until you agree to the new amount." };
    case "signing":
      return { title: "The sender is approving it", body: "Their wallet is open. Nothing has been sent yet." };
    case "submitted":
      return { title: "Your payment was sent", body: "It’s on Base, waiting for its first confirmation." };
    case "confirming":
      return chain === "solana"
        ? { title: "On its way to Solana", body: "Base has confirmed it. It isn’t in your wallet until Solana confirms it too." }
        : { title: "Almost there", body: "Base has it and is confirming it. It isn’t final yet." };
    case "received":
      return { title: `Received on ${chain === "solana" ? "Solana" : "Base"}`, body: "It’s in your wallet now." };
    case "failed":
      return { title: "That try didn’t go through", body: "No money moved. The sender can try again, and you don’t need to do anything." };
    case "unknown":
      return { title: "We’re checking on your payment", body: "We can’t tell yet whether it went through. The sender can’t send it again until we know." };
  }
}

/** One short line for the sender’s list. */
export function senderText(stage: PaymentStage, chain: Network | null): string {
  switch (stage) {
    case "undecided":
      return "Still choosing";
    case "with_sender":
      return "Ready to pay";
    case "paused":
      return "Paused until they agree again";
    case "signing":
      return "Waiting for your signature";
    case "submitted":
      return "Sent, waiting for Base";
    case "confirming":
      return chain === "solana" ? "On its way to Solana" : "Confirming on Base";
    case "received":
      return "Paid";
    case "failed":
      return "Failed. No money left your wallet";
    case "unknown":
      return "Not clear yet. Don’t pay again";
  }
}

/** The same stages, worked out from what is stored about a real test payment. */
export function stageOf(facts: { received: boolean; agreed: boolean; locked: boolean; attempt: AttemptState | null; attention: boolean }): PaymentStage {
  if (facts.received) return "received";
  switch (facts.attempt) {
    case "received":
      return "received";
    case "submitted":
      return "submitted";
    case "source_confirmed":
    case "attested":
    case "delivering":
      return "confirming";
    // The wallet was opened and hasn’t answered. A payment may or may not exist.
    case "signature_requested":
    case "needs_attention":
      return "unknown";
    case "failed":
      return facts.locked ? "failed" : facts.agreed ? "with_sender" : "undecided";
    default:
  }
  if (facts.locked) return "signing";
  if (facts.agreed) return "with_sender";
  return facts.attention ? "paused" : "undecided";
}
