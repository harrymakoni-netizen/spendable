"use client";

import { useState } from "react";
import { grossAmounts, mayaOutcome, personIn } from "@/domain/demo";
import { formatCents, formatUsdc, MoneyError, parseCents } from "@/domain/money";
import { EXAMPLE_CARD_PRICING, quoteCard, type CardProblem, type Network } from "@/domain/quote";
import { Ledger, Usdc } from "../ui";
import type { StepProps } from "./demo";

export function cardProblemText(problem: CardProblem): string {
  switch (problem.code) {
    case "BELOW_MINIMUM":
      return `The smallest load for this card is $${formatCents(problem.minimumCents)}.`;
    case "UNAFFORDABLE":
      return `With fees, that’s ${formatUsdc(problem.shortByMicro)} USDC more than this payment. Choose a smaller amount. Your payment isn’t affected.`;
    case "NEEDS_SOLANA":
      return "This card is paid for with USDC on Solana.";
  }
}

/** Optional card load, shared by the first step and the card step. */
export function CardPlanner({ state, dispatch }: StepProps) {
  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const [text, setText] = useState(plan === null ? "" : formatCents(plan).replace(/\.00$/, ""));
  const [custom, setCustom] = useState(plan !== null && plan !== 2_500n && plan !== 10_000n);
  const [error, setError] = useState<string | null>(null);
  const problem = plan === null ? null : mayaOutcome(state, "solana", plan).cardProblem;

  const pick = (cents: bigint | null) => {
    setCustom(false);
    setError(null);
    dispatch({ type: "planCard", cents });
  };
  const type = (value: string) => {
    setText(value);
    try {
      const cents = parseCents(value);
      setError(null);
      dispatch({ type: "planCard", cents });
    } catch (e) {
      setError(value.trim() === "" ? "Enter an amount, or choose no card." : (e as MoneyError).message);
      dispatch({ type: "planCard", cents: null });
    }
  };
  const options: { label: string; cents: bigint | null }[] = [
    { label: "No card", cents: null },
    { label: "$25", cents: 2_500n },
    { label: "$100", cents: 10_000n },
  ];
  const message = error ?? (problem && cardProblemText(problem));

  return (
    <fieldset>
      <legend className="font-semibold">Put some on a virtual card? This is optional.</legend>
      <p className="mt-1 text-[0.9375rem] text-moss">For online shopping only. Some shops may not accept it. You can also decide later.</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map((option) => (
          <label key={option.label} className="choice flex! min-h-12 items-center gap-2 px-3! py-2!">
            <input type="radio" name="card-plan" checked={!custom && plan === option.cents} onChange={() => pick(option.cents)} />
            {option.label}
          </label>
        ))}
        <label className="choice flex! min-h-12 items-center gap-2 px-3! py-2!">
          <input type="radio" name="card-plan" checked={custom} onChange={() => { setCustom(true); type(text); }} />
          Other
        </label>
      </div>
      {custom && (
        <div className="mt-3">
          <label htmlFor="card-amount" className="font-medium">Amount in dollars</label>
          <input
            id="card-amount"
            className="field figures mt-1 max-w-48 block"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? "card-problem" : undefined}
            onChange={(event) => type(event.target.value)}
          />
        </div>
      )}
      {message && <p id="card-problem" role="alert" className="mt-2 text-brick">{message}</p>}
    </fieldset>
  );
}

function Comparison({ state }: Pick<StepProps, "state">) {
  const plan = state.cardPlan === null ? 10_000n : BigInt(state.cardPlan);
  const columns = [
    { name: "Solana, new card", result: mayaOutcome(state, "solana", plan, true) },
    { name: "Solana, same card again", result: mayaOutcome(state, "solana", plan, false) },
    { name: "Base", result: mayaOutcome(state, "base", null) },
  ];
  if (columns.some((c) => c.result.cardProblem)) return null;
  const rows = [
    ["Allocated", "gross"],
    ["Delivery", "transferDeduction"],
    ["New card", "issuance"],
    ["Card load fee", "loadFee"],
    ["On the card", "cardCredit"],
    ["Left in wallet", "walletAfterCard"],
  ] as const;
  return (
    <details className="group border-y-[1.5px] border-rule">
      <summary className="min-h-12 content-center font-semibold">Compare the full cost of a ${formatCents(plan).replace(/\.00$/, "")} card with Base</summary>
      <div className="pb-4">
        <table className="w-full border-collapse text-[0.9375rem]">
          <thead>
            <tr className="border-b-[1.5px] border-ink align-bottom">
              <th scope="col" className="py-2 text-left font-semibold">USDC</th>
              {columns.map((c) => (
                <th key={c.name} scope="col" className="w-[23%] py-2 pl-2 text-right leading-tight font-semibold">{c.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, key]) => (
              <tr key={key} className={`border-b border-rule ${key === "walletAfterCard" ? "font-semibold" : ""}`}>
                <th scope="row" className="py-2 text-left font-[inherit]">{label}</th>
                {columns.map((c) => (
                  <td key={c.name} className="figures py-2 pl-2 text-right">{formatUsdc(c.result.outcome[key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-[0.9375rem] text-moss">
          Assumes 1 USDC = $1, an example delivery fee of 1.00 USDC, and Vibed’s online card prices: $10.05 for a new card, then 3.8% plus $0.10 per load. The sender
          pays Base network gas either way.
        </p>
      </div>
    </details>
  );
}

export function ChooseStep({ state, dispatch }: StepProps) {
  const [asked, setAsked] = useState(false);
  const maya = personIn(state, "maya");
  const gross = grossAmounts(state).maya;
  const plan = state.cardPlan === null ? null : BigInt(state.cardPlan);
  const { outcome, cardProblem } = mayaOutcome(state, maya.network ?? "base", maya.network === "solana" ? plan : null);
  const locked = maya.leg !== "waiting";
  const options: { network: Network; lines: string[] }[] = [
    { network: "base", lines: [`You receive ${formatUsdc(gross)}`, "No delivery fee", "No virtual card"] },
    { network: "solana", lines: [`You receive ${formatUsdc(mayaOutcome(state, "solana", null).outcome.netReceived)}`, "1.00 delivery fee", "Virtual card, if you want one"] },
  ];

  return (
    <div>
      <p className="text-moss">You’re Maya. {state.round > 1 ? "It’s the next payday and a new invitation has arrived." : "This invitation just arrived."}</p>
      <h1 className="mt-2 text-[clamp(1.6rem,5vw,2.4rem)]">You’ve been allocated</h1>
      <p className="mt-1"><Usdc micro={gross} className="text-[clamp(3rem,14vw,5.25rem)] leading-none font-semibold" /></p>
      <p className="mt-3">For {maya.work} on Website redesign. <strong className="font-semibold">Awaiting sender approval.</strong></p>

      <form
        className="mt-7 grid gap-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (!maya.network) return setAsked(true);
          if (cardProblem) return;
          dispatch({ type: "go", step: "approve" });
        }}
      >
        <fieldset aria-describedby={asked && !maya.network ? "choose-problem" : undefined}>
          <legend className="font-semibold">Where do you want to receive it?</legend>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3">
            {options.map(({ network, lines }) => (
              <label key={network} className="choice p-3! sm:p-4!">
                <span className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="network"
                    disabled={locked}
                    checked={maya.network === network}
                    onChange={() => dispatch({ type: "choose", person: "maya", network })}
                  />
                  <span className="font-display text-xl font-semibold">{network === "base" ? "Base" : "Solana"}</span>
                </span>
                <span className="figures mt-2 grid gap-0.5 text-[0.9375rem] leading-snug">
                  {lines.map((line, i) => <span key={line} className={i === 0 ? "font-semibold" : "text-moss"}>{line}</span>)}
                </span>
              </label>
            ))}
          </div>
          {asked && !maya.network && <p id="choose-problem" role="alert" className="mt-2 text-brick">Choose Base or Solana to continue.</p>}
        </fieldset>

        {maya.network === "solana" && !state.funded && <CardPlanner key={state.round} state={state} dispatch={dispatch} />}

        {maya.network && (
          <div aria-live="polite">
            <Ledger
              label="What this choice gives you"
              rows={[
                { label: "Allocated to you", value: <Usdc micro={outcome.gross} /> },
                ...(outcome.transferDeduction ? [{ label: "Delivery to Solana", value: <Usdc micro={-outcome.transferDeduction} /> }] : []),
                ...(outcome.cardCredit
                  ? [
                      { label: "Goes on your card", note: `Costs ${formatUsdc(outcome.issuance + outcome.loadFee)} more: ${outcome.issuance ? "$10.05 new card, " : ""}$${formatCents(quoteCard(plan!, false, EXAMPLE_CARD_PRICING).loadFeeCents)} load fee`, value: <Usdc micro={-(outcome.cardCredit + outcome.issuance + outcome.loadFee)} /> },
                    ]
                  : []),
                { label: "Left in your wallet", value: <Usdc micro={outcome.walletAfterCard} />, strong: true },
              ]}
            />
          </div>
        )}
        <Comparison state={state} />
        <button type="submit" className="btn btn-primary w-full sm:w-fit">{locked ? "Continue" : "Save my choice"}</button>
      </form>
    </div>
  );
}
