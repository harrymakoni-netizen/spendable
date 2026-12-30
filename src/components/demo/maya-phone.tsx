"use client";

import { useState } from "react";
import { grossAmounts, mayaOutcome, mayaWallet, netFor, personIn, PURCHASE_CENTS } from "@/domain/demo";
import { formatCents, formatUsdc, MoneyError, parseCents } from "@/domain/money";
import type { CardProblem, Network } from "@/domain/quote";
import { LogoMark } from "../logo";
import { Ledger, NetworkMark, Notice, Tick, Usd, Usdc } from "../ui";
import { VirtualCard } from "../virtual-card";
import type { ScreenProps } from "./demo";

function problemText(problem: CardProblem): string {
  switch (problem.code) {
    case "BELOW_MINIMUM":
      return `The smallest load for this card is $${formatCents(problem.minimumCents)}.`;
    case "UNAFFORDABLE":
      return `With fees, that’s ${formatUsdc(problem.shortByMicro)} USDC more than this payment. Try less. Your payment isn’t affected.`;
    case "NEEDS_SOLANA":
      return "This card is paid for with USDC on Solana.";
  }
}

export function MayaPhone(props: ScreenProps) {
  const { state } = props;
  const maya = personIn(state, "maya");
  return (
    <div className="phone">
      <div className="flex items-center justify-between px-5 pt-4 pb-1 sm:px-8 lg:px-6 lg:pt-5">
        <LogoMark className="h-7" />
        <span className="text-[0.9375rem] font-[560]">Maya</span>
      </div>
      <div className="mx-auto max-w-lg px-5 pt-4 pb-7 sm:px-8 lg:min-h-[40rem] lg:px-6">
        {maya.leg === "received" ? <Received {...props} /> : state.mayaReady ? <Waiting {...props} /> : <Choose key={state.round} {...props} />}
      </div>
    </div>
  );
}

function CardPlanner({ state, dispatch, id }: ScreenProps) {
  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const preset = plan === null || plan === 2_500n || plan === 10_000n;
  const [custom, setCustom] = useState(!preset);
  const [text, setText] = useState(plan === null ? "" : formatCents(plan).replace(/\.00$/, ""));
  const [error, setError] = useState<string | null>(null);
  const problem = plan === null ? null : mayaOutcome(state, "solana", plan).cardProblem;
  const message = error ?? (problem && problemText(problem));

  const pick = (cents: bigint | null) => {
    setCustom(false);
    setError(null);
    dispatch({ type: "planCard", cents });
  };
  const type = (value: string) => {
    setText(value);
    try {
      dispatch({ type: "planCard", cents: parseCents(value) });
      setError(null);
    } catch (e) {
      setError(value.trim() === "" ? "Enter an amount, or choose no card." : (e as MoneyError).message);
      dispatch({ type: "planCard", cents: null });
    }
  };
  const chip = "flex min-h-11 flex-1 items-center justify-center rounded-md bg-mist px-3 font-[560] whitespace-nowrap has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";
  return (
    <fieldset>
      <legend className="font-[640]">Put some on a virtual card</legend>
      <p className="text-[0.875rem] text-moss">Optional. For online shopping, though some shops may not take it.</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {([["No card", null], ["$25", 2_500n], ["$100", 10_000n]] as const).map(([label, cents]) => (
          <label key={label} className={chip}>
            <input type="radio" name={`${id}-card`} className="sr-only" checked={!custom && plan === cents} onChange={() => pick(cents)} />
            {label}
          </label>
        ))}
        <label className={chip}>
          <input type="radio" name={`${id}-card`} className="sr-only" checked={custom} onChange={() => { setCustom(true); type(text); }} />
          Other
        </label>
      </div>
      {custom && (
        <div className="mt-3">
          <label htmlFor={`${id}-amount`} className="text-[0.9375rem] font-[560]">Amount in dollars</label>
          <input id={`${id}-amount`} className="field money mt-1 block" inputMode="decimal" autoComplete="off" value={text} aria-invalid={message ? true : undefined} aria-describedby={message ? `${id}-card-problem` : undefined} onChange={(e) => type(e.target.value)} />
        </div>
      )}
      {message && <p id={`${id}-card-problem`} role="alert" className="mt-2 text-[0.9375rem] text-brick">{message}</p>}
    </fieldset>
  );
}

function Choose({ state, dispatch, id, onSwitch }: ScreenProps) {
  const [asked, setAsked] = useState(false);
  const maya = personIn(state, "maya");
  const gross = grossAmounts(state).maya;
  const plan = maya.network === "solana" && state.cardPlan !== null ? BigInt(state.cardPlan) : null;
  const { outcome, cardProblem } = mayaOutcome(state, maya.network ?? "base", plan);
  const options: { network: Network; fee: string; card: string }[] = [
    { network: "base", fee: "No delivery fee", card: "No virtual card" },
    { network: "solana", fee: "1.00 delivery fee", card: "Virtual card available" },
  ];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!maya.network) return setAsked(true);
        if (cardProblem) return;
        dispatch({ type: "saveChoice" });
      }}
    >
      <p className="text-moss">Website redesign{state.round > 1 ? `, payday ${state.round}` : ""}</p>
      <h1 className="mt-1 text-[1.375rem] leading-tight! tracking-[-0.025em]!">You’ve been allocated</h1>
      <p className="money text-[clamp(3rem,15vw,3.6rem)] -ml-[0.05em] leading-[1.05] font-[720] tracking-[-0.055em]">{formatUsdc(gross)}</p>
      <p className="text-[0.9375rem]">USDC. <strong>Awaiting sender approval.</strong></p>

      <fieldset className="mt-6" aria-describedby={asked && !maya.network ? `${id}-choose` : undefined}>
        <legend className="font-[640]">Where do you want to receive it?</legend>
        <div className="mt-2.5 grid gap-2">
          {options.map(({ network, fee, card }) => (
            <label key={network} className="choice flex! items-center gap-3">
              <input type="radio" name={`${id}-network`} checked={maya.network === network} onChange={() => dispatch({ type: "choose", person: "maya", network })} aria-label={network === "base" ? "Base" : "Solana"} />
              <span className="min-w-0 flex-1">
                <span className="block text-[1.125rem] leading-tight font-[660]">{network === "base" ? "Base" : "Solana"}</span>
                <span className="block text-[0.875rem] text-moss">{fee}<br />{card}</span>
              </span>
              <span className="money text-right text-[1.125rem] font-[660]">{formatUsdc(mayaOutcome(state, network, null).outcome.netReceived)}</span>
            </label>
          ))}
        </div>
        {asked && !maya.network && <p id={`${id}-choose`} role="alert" className="mt-2 text-[0.9375rem] text-brick">Choose Base or Solana to continue.</p>}
      </fieldset>

      {maya.network === "solana" && <div className="mt-6"><CardPlanner state={state} dispatch={dispatch} id={id} /></div>}
      {outcome.cardCredit > 0n && (
        <div className="mt-5 text-[0.9375rem]" aria-live="polite">
          <Ledger
            label="What this choice gives you"
            rows={[
              { label: "Received on Solana", value: formatUsdc(outcome.netReceived) },
              ...(outcome.issuance ? [{ label: "New card", value: `−${formatUsdc(outcome.issuance)}` }] : [{ label: "New card", value: "0.00", note: "You already have one" }]),
              { label: "Load fee", value: `−${formatUsdc(outcome.loadFee)}` },
              { label: "On your card", value: `−${formatUsdc(outcome.cardCredit)}` },
              { label: "Left in your wallet", value: <Usdc micro={outcome.walletAfterCard} />, strong: true },
            ]}
          />
        </div>
      )}
      <button type="submit" className="btn btn-primary mt-6 w-full">Save my choice</button>
      {onSwitch && <p className="mt-3 text-center text-[0.875rem] text-moss">The sender sees your network and wallet, never your card.</p>}
    </form>
  );
}

function Waiting({ state, dispatch, onSwitch }: ScreenProps) {
  const maya = personIn(state, "maya");
  return (
    <div role="status">
      <h1 className="text-[1.75rem] leading-tight!">{maya.leg === "sending" ? "Your payment is on its way" : "Your choice is with the sender"}</h1>
      <p className="mt-3">Nothing has been sent yet. You can close this and come back.</p>
      <div className="mt-6 rounded-md bg-mist p-4">
        <Ledger rows={[{ label: "Network", value: <NetworkMark network={maya.network} /> }, { label: "You’ll receive", value: <Usdc micro={netFor(state, "maya")} />, strong: true }]} />
      </div>
      {maya.leg === "waiting" && (
        <div className="mt-5 grid gap-2">
          <button type="button" className="btn btn-primary lg:hidden" onClick={onSwitch}>Now pay the team</button>
          <button type="button" className="btn btn-secondary" onClick={() => dispatch({ type: "reopenChoice" })}>Change my choice</button>
        </div>
      )}
    </div>
  );
}

function Received(props: ScreenProps) {
  const { state, dispatch, id } = props;
  const maya = personIn(state, "maya");
  const net = netFor(state, "maya");
  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const { outcome, cardProblem } = mayaOutcome(state, maya.network!, plan);
  const card = state.card;

  if (state.funded && card) {
    const declined = card.events.at(-1)?.kind === "declined";
    return (
      <div>
        <h1 className="mb-4 text-[1.375rem] leading-tight! tracking-[-0.025em]!">Your card has ${formatCents(BigInt(card.balanceCents))}</h1>
        <VirtualCard balance={BigInt(card.balanceCents)} last4={null} frozen={card.frozen} label="Example card" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-primary btn-small" onClick={() => dispatch({ type: "purchase" })}>Spend ${formatCents(PURCHASE_CENTS)}</button>
          <button type="button" className="btn btn-secondary btn-small" aria-pressed={card.frozen} onClick={() => dispatch({ type: "freeze", frozen: !card.frozen })}>{card.frozen ? "Unfreeze" : "Freeze"}</button>
        </div>
        {(card.frozen || declined) && <div className="mt-3"><Notice live>{declined ? "Declined. The card is frozen, so the balance didn’t change." : "Frozen. Try to spend now and it will be declined."}</Notice></div>}
        <ul aria-label="Card activity" className="rows mt-4 text-[0.9375rem]">
          {[...card.events].reverse().slice(0, 5).map((event, i) => (
            <li key={card.events.length - i} className="flex justify-between gap-4 py-2.5">
              <span className={event.kind === "declined" ? "text-brick" : ""}>{event.kind === "load" ? "Added to card" : event.kind === "purchase" ? "Example shop" : event.kind === "declined" ? "Example shop, declined" : event.text}</span>
              {event.kind === "load" ? <span className="money">+<Usd cents={BigInt(event.cents)} /></span> : event.kind === "purchase" ? <span className="money">−<Usd cents={BigInt(event.cents)} /></span> : event.kind === "declined" ? <Usd cents={BigInt(event.cents)} className="line-through" /> : null}
            </li>
          ))}
        </ul>
        <p className="mt-3 rounded-md bg-mist px-4 py-3 text-[0.9375rem]"><Usdc micro={mayaWallet(state)} className="font-[640]" /> is still in your wallet.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="rounded-lg bg-lime px-5 py-5">
        <p className="flex items-center gap-2 font-[620]"><Tick /> Received on {maya.network === "solana" ? "Solana" : "Base"}</p>
        <h1 className="money mt-1 text-[clamp(2.75rem,14vw,3.4rem)] font-[720] tracking-[-0.055em]!">{formatUsdc(net)}</h1>
        <p className="text-[0.9375rem]">USDC, in your wallet now</p>
      </div>
      {maya.network === "base" ? (
        <p className="mt-5">That’s all of it, with no delivery fee. The virtual card is paid for on Solana, so it isn’t offered here.</p>
      ) : state.cardSkipped ? (
        <div className="mt-5 grid gap-3">
          <p>You skipped the card. All of it stays in your wallet.</p>
          <button type="button" className="btn btn-secondary" onClick={() => dispatch({ type: "planCard", cents: null })}>Look at the card again</button>
        </div>
      ) : (
        <div className="mt-6">
          <CardPlanner {...props} id={`${id}-later`} />
          {plan !== null && !cardProblem && (
            <div className="mt-5 text-[0.9375rem]">
              <Ledger
                label="Card payment"
                rows={[
                  { label: "On your card", value: formatUsdc(outcome.cardCredit) },
                  { label: "New card", value: formatUsdc(outcome.issuance), note: card ? "You already have one" : undefined },
                  { label: "Load fee", value: formatUsdc(outcome.loadFee) },
                  { label: "Leaves your wallet", value: <Usdc micro={outcome.cardCredit + outcome.issuance + outcome.loadFee} />, strong: true },
                ]}
              />
            </div>
          )}
          <div className="mt-5 grid gap-2">
            {plan !== null && !cardProblem && <button type="button" className="btn btn-primary" onClick={() => dispatch({ type: "fundCard" })}>Put ${formatCents(plan).replace(/\.00$/, "")} on the card</button>}
            <button type="button" className="btn btn-secondary" onClick={() => dispatch({ type: "skipCard" })}>Skip the card</button>
          </div>
        </div>
      )}
    </div>
  );
}
