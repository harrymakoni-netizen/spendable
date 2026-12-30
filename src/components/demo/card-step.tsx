"use client";

import { mayaOutcome, mayaWallet, netFor, personIn, PURCHASE_CENTS } from "@/domain/demo";
import { centsToMicro, formatCents } from "@/domain/money";
import { VirtualCard } from "../virtual-card";
import { Ledger, Notice, Usd, Usdc } from "../ui";
import { CardPlanner } from "./choose-step";
import type { StepProps } from "./demo";

export function CardStep({ state, dispatch }: StepProps) {
  const maya = personIn(state, "maya");
  const next = <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={() => dispatch({ type: "go", step: "result" })}>See the result</button>;

  if (maya.network === "base") {
    return (
      <div>
        <p className="text-moss">You’re Maya again.</p>
        <h1 className="mt-2 text-[clamp(1.75rem,5vw,2.6rem)]">Your USDC is on Base</h1>
        <p className="mt-3 max-w-[56ch]">
          All <Usdc micro={netFor(state, "maya")} /> is in your wallet, ready to use. The virtual card is paid for with USDC on Solana, so there’s no card step for this
          choice.
        </p>
        <div className="mt-6">{next}</div>
      </div>
    );
  }

  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const { outcome, cardProblem } = mayaOutcome(state, "solana", plan);
  const card = state.card;

  if (!state.funded) {
    return (
      <div>
        <p className="text-moss">You’re Maya again. <Usdc micro={netFor(state, "maya")} /> arrived in your Solana wallet.</p>
        <h1 className="mt-2 text-[clamp(1.75rem,5vw,2.6rem)]">{card ? "Add to your card" : "Put some on a card"}</h1>
        <p className="mt-3 max-w-[56ch]">This is a second, separate payment, and it’s up to you. The money stays in your wallet until you confirm.</p>
        <div className="mt-6"><CardPlanner state={state} dispatch={dispatch} /></div>
        {plan !== null && !cardProblem && (
          <div className="mt-6">
            <Ledger
              label="Card payment"
              rows={[
                { label: "Goes on the card", value: <Usdc micro={outcome.cardCredit} /> },
                ...(card ? [{ label: "New card", value: <Usdc micro={0n} />, note: "You already have one, so this load skips the $10.05." }] : [{ label: "New card", value: <Usdc micro={outcome.issuance} /> }]),
                { label: "Load fee", value: <Usdc micro={outcome.loadFee} /> },
                { label: "Total from your wallet", value: <Usdc micro={outcome.cardCredit + outcome.issuance + outcome.loadFee} />, strong: true },
                { label: "Left in your wallet", value: <Usdc micro={outcome.walletAfterCard} /> },
              ]}
            />
          </div>
        )}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {plan !== null && !cardProblem && (
            <button type="button" className="btn btn-primary" onClick={() => dispatch({ type: "fundCard" })}>Simulate this card payment</button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => { dispatch({ type: "planCard", cents: null }); dispatch({ type: "go", step: "result" }); }}>
            Skip the card
          </button>
        </div>
      </div>
    );
  }

  const spent = card!.events.some((e) => e.kind === "purchase");
  const declined = card!.events.some((e) => e.kind === "declined");
  return (
    <div>
      <p className="text-moss">You’re Maya again.</p>
      <h1 className="mt-2 text-[clamp(1.75rem,5vw,2.6rem)]">Your card has ${formatCents(BigInt(card!.balanceCents))}</h1>
      <div className="mt-6"><VirtualCard balance={BigInt(card!.balanceCents)} last4="0000" frozen={card!.frozen} label="Example card" /></div>

      <div className="mt-5 grid gap-3 sm:flex">
        <button type="button" className="btn btn-secondary" onClick={() => dispatch({ type: "purchase" })}>
          {spent || card!.frozen ? "Simulate another purchase" : <>Simulate a ${formatCents(PURCHASE_CENTS)} purchase</>}
        </button>
        <button type="button" className="btn btn-secondary" aria-pressed={card!.frozen} onClick={() => dispatch({ type: "freeze", frozen: !card!.frozen })}>
          {card!.frozen ? "Unfreeze card" : "Freeze card"}
        </button>
      </div>
      {card!.frozen && (
        <div className="mt-4">
          <Notice live>{declined ? "The purchase was declined because the card is frozen. The balance didn’t change." : "The card is frozen. Try a purchase now and it will be declined."}</Notice>
        </div>
      )}

      <h2 className="mt-8 text-xl">Card activity</h2>
      <ul aria-live="polite" className="figures mt-2 border-t-[1.5px] border-ink">
        {[...card!.events].reverse().map((event, i) => (
          <li key={card!.events.length - i} className="flex justify-between gap-4 border-b border-rule py-2.5">
            <span className={event.kind === "declined" ? "text-brick" : ""}>{event.text}</span>
            <span className="shrink-0">
              {event.kind === "load" ? <>+<Usd cents={BigInt(event.cents)} /></> : event.kind === "purchase" ? <>−<Usd cents={BigInt(event.cents)} /></> : event.kind === "declined" ? <Usd cents={0n} /> : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[0.9375rem] text-moss">
        <Usdc micro={mayaWallet(state)} /> is still in your wallet. The <Usdc micro={centsToMicro(BigInt(state.funded.creditCents))} /> on the card came out of the payment you
        received.
      </p>
      <div className="mt-7">{next}</div>
    </div>
  );
}
