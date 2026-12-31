"use client";

import { useState } from "react";
import { cardSpend, feeFor, grossAmounts, mayaOutcome, mayaWallet, netFor, personIn, PURCHASE_CENTS, stageFor, type CardEvent, type DemoAction, type DemoState } from "@/domain/demo";
import { formatCents, formatUsdc, MoneyError, parseCents } from "@/domain/money";
import { recipientText, type PaymentStage } from "@/domain/progress";
import { EXAMPLE_CARD_PRICING, type CardProblem, type Network } from "@/domain/quote";
import { LogoMark } from "../logo";
import { Timeline, type TimelineStep } from "../timeline";
import { Ledger, NetworkMark, Notice, Simulated, Tick, Usd, Usdc } from "../ui";
import { VirtualCard } from "../virtual-card";

type ScreenProps = {
  state: DemoState;
  dispatch: (action: DemoAction) => void;
  /** Keeps form names apart when a screen appears more than once on a page. */
  id: string;
  /** Lets the phone layout’s fixed button send the choice. */
  form?: string;
};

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
  const stage = stageFor(state, "maya");
  const { title, body } = recipientText(stage, personIn(state, "maya").network);
  return (
    <div className="phone">
      <div className="flex items-center justify-between px-5 pt-4 pb-1 sm:px-8 lg:px-6 lg:pt-5">
        <LogoMark className="h-7" />
        <span className="flex items-center gap-3 text-[0.9375rem] font-[560]"><Simulated /> Maya</span>
      </div>
      {/* Always present, so screen readers hear each change once, in the same words as the screen. */}
      <p role="status" className="sr-only">{stage === "undecided" ? "" : `Simulated. ${title}. ${body}`}</p>
      <div className="mx-auto max-w-lg px-5 pt-3 pb-7 sm:px-8 lg:min-h-[40rem] lg:px-6">
        {stage === "received" ? <Received {...props} /> : stage === "undecided" ? <Choose key={state.round} {...props} /> : <Progress {...props} stage={stage} />}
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

function Choose({ state, dispatch, id, form }: ScreenProps) {
  const [asked, setAsked] = useState(false);
  const maya = personIn(state, "maya");
  const gross = grossAmounts(state).maya;
  const plan = maya.network === "solana" && state.cardPlan !== null ? BigInt(state.cardPlan) : null;
  const { outcome, cardProblem } = mayaOutcome(state, maya.network ?? "base", plan);
  const options: { network: Network; fee: string; card: string }[] = [
    { network: "base", fee: "No delivery fee", card: "No virtual card" },
    { network: "solana", fee: `${formatUsdc(feeFor(state, "maya", "solana"))} delivery fee`, card: "Virtual card available" },
  ];
  return (
    <form
      id={form}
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
          <p className="mt-3 text-[0.875rem] text-moss">
            This costs {formatUsdc(outcome.transferDeduction + outcome.issuance + outcome.loadFee)} in all, with delivery.
            {outcome.issuance > 0n && ` Next payday the same load costs ${formatUsdc(outcome.transferDeduction + outcome.loadFee)}, because you’ll have the card.`}
          </p>
        </div>
      )}
      <button type="submit" className={`btn btn-primary mt-6 w-full ${form ? "max-lg:hidden" : ""}`}>Save my choice</button>
      <p className="mt-3 text-center text-[0.875rem] text-moss">The sender sees your network, wallet and amount, and nothing about a card.</p>
    </form>
  );
}

/** Every state between choosing and receiving. The words come from the stage and nowhere else. */
function Progress({ state, dispatch, stage }: ScreenProps & { stage: PaymentStage }) {
  const maya = personIn(state, "maya");
  const { title, body } = recipientText(stage, maya.network);
  const net = netFor(state, "maya");
  const minimum = BigInt(maya.minMicro ?? "0");
  const order: PaymentStage[] = ["signing", "submitted", "confirming", "received"];
  const at = stage === "unknown" ? 1 : order.indexOf(stage);
  const step = (label: string, i: number): TimelineStep => ({ label, state: stage === "unknown" && i === 1 ? "problem" : at > i ? "done" : at === i ? "now" : "next" });
  return (
    <div>
      <h1 className="text-[1.75rem] leading-tight!">{title}</h1>
      <p className="mt-3">{body}</p>
      <div className="mt-6 rounded-md bg-mist p-4">
        <Ledger rows={stage === "paused"
          ? [{ label: "You agreed to at least", value: <Usdc micro={minimum} /> }, { label: "You’d get now", value: <Usdc micro={net} />, strong: true }]
          : [{ label: "Network", value: <NetworkMark network={maya.network} /> }, { label: "You agreed to at least", value: <Usdc micro={minimum} /> }, { label: "You’ll receive", value: <Usdc micro={net} />, strong: true }]} />
      </div>
      {["signing", "submitted", "confirming", "unknown"].includes(stage) && (
        <div className="mt-6">
          <Timeline label="Payment progress" steps={[step("Signed by the sender", 0), step("Confirmed on Base", 1), ...(maya.network === "solana" ? [step("Confirmed on Solana", 2)] : [step("Final on Base", 2)])]} />
        </div>
      )}
      {stage === "paused" && <button type="button" className="btn btn-primary mt-5 w-full max-lg:hidden" onClick={() => dispatch({ type: "agreeAgain" })}>Accept {formatUsdc(net)}</button>}
      {maya.leg === "waiting" && <button type="button" className="btn btn-secondary mt-5 w-full" onClick={() => dispatch({ type: "reopenChoice" })}>Change my choice</button>}
    </div>
  );
}

const EVENT_TEXT: Record<CardEvent["kind"], string> = {
  load: "Added to card", purchase: "Example shop", declined: "Example shop, declined", frozen: "Card frozen", unfrozen: "Card unfrozen",
};

function Received(props: ScreenProps) {
  const { state, dispatch, id } = props;
  const maya = personIn(state, "maya");
  const net = netFor(state, "maya");
  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const { outcome, cardProblem } = mayaOutcome(state, maya.network!, plan);
  const card = state.card;

  if (state.funded && card) {
    const last = card.events.at(-1);
    const { costs } = cardSpend(state);
    const loadFee = BigInt(state.funded.loadFeeCents);
    return (
      <div>
        <h1 className="mb-4 text-[1.375rem] leading-tight! tracking-[-0.025em]!">Your card has ${formatCents(BigInt(card.balanceCents))}</h1>
        <VirtualCard balance={BigInt(card.balanceCents)} last4={null} frozen={card.frozen} label="Example card" simulated />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-primary btn-small" onClick={() => dispatch({ type: "purchase" })}>Spend ${formatCents(PURCHASE_CENTS)}</button>
          <button type="button" className="btn btn-secondary btn-small" aria-pressed={card.frozen} onClick={() => dispatch({ type: "freeze", frozen: !card.frozen })}>{card.frozen ? "Unfreeze" : "Freeze"}</button>
        </div>
        {(last?.kind === "declined" || card.frozen) && (
          <div className="mt-3">
            <Notice live>
              {last?.kind !== "declined" ? "Frozen. Try to spend now and it will be declined."
                : last.reason === "frozen" ? "Declined. The card is frozen, so the balance didn’t change."
                  : "Declined. There isn’t enough on the card, so the balance didn’t change."}
            </Notice>
          </div>
        )}
        <dl aria-label="Your money" className="mt-4 grid grid-cols-3 gap-2 rounded-md bg-mist px-3.5 py-3">
          {([["Loaded this payday", <Usd key="l" cents={BigInt(state.funded.creditCents)} />], ["On the card now", <Usd key="c" cents={BigInt(card.balanceCents)} />], ["In your wallet", <Usdc key="w" micro={mayaWallet(state)} />]] as const).map(([label, value]) => (
            <div key={label} className="flex flex-col justify-between gap-1">
              <dt className="text-[0.875rem] leading-tight text-moss">{label}</dt>
              <dd className="text-[0.9375rem] font-[660] tracking-[-0.03em]">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[0.875rem] text-moss">
          {state.funded.issueCents === "0"
            ? <>Loading it cost <Usdc micro={costs} />. You already had the card, so you didn’t pay <Usd cents={EXAMPLE_CARD_PRICING.issueCents} /> for a new one.</>
            : <>Card costs were <Usdc micro={costs} />: <Usd cents={BigInt(state.funded.issueCents)} /> once for the card and <Usd cents={loadFee} /> to load it. Next time it’s <Usd cents={loadFee} />.</>}
        </p>
        <ul aria-label="Card activity" className="rows mt-3 text-[0.9375rem]">
          {[...card.events].reverse().slice(0, 5).map((event, i) => (
            <li key={card.events.length - i} className="flex justify-between gap-4 py-2.5">
              <span className={event.kind === "declined" ? "text-brick" : ""}>{EVENT_TEXT[event.kind]}</span>
              {event.kind === "load" ? <span className="money">+<Usd cents={BigInt(event.cents)} /></span> : event.kind === "purchase" ? <span className="money">−<Usd cents={BigInt(event.cents)} /></span> : event.kind === "declined" ? <Usd cents={BigInt(event.cents)} className="line-through" /> : null}
            </li>
          ))}
        </ul>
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
          {card && <p className="mb-4 text-[0.9375rem]">You already have a card with <Usd cents={BigInt(card.balanceCents)} className="font-[640]" /> on it{card.frozen ? ", and it’s frozen" : ""}.</p>}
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
            {plan !== null && !cardProblem && <button type="button" className="btn btn-primary max-lg:hidden" onClick={() => dispatch({ type: "fundCard" })}>Put ${formatCents(plan).replace(/\.00$/, "")} on the card</button>}
            <button type="button" className={`btn btn-secondary ${plan === null || cardProblem ? "max-lg:hidden" : ""}`} onClick={() => dispatch({ type: "skipCard" })}>Skip the card</button>
          </div>
        </div>
      )}
    </div>
  );
}
