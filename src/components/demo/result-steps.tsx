"use client";

import Link from "next/link";
import { useState } from "react";
import { DEMO_TOTAL, grossAmounts, netFor, personIn, summarize, type PersonId } from "@/domain/demo";
import { centsToMicro, formatUsdc } from "@/domain/money";
import { EXAMPLE_CARD_PRICING } from "@/domain/quote";
import { formatBps, parsePercent, splitByBps, SplitError } from "@/domain/split";
import { Ledger, NetworkMark, Notice, Usdc } from "../ui";
import type { StepProps } from "./demo";

export function ReceiptStep({ state, dispatch }: StepProps) {
  const gross = grossAmounts(state);
  const total = summarize(state);
  return (
    <div>
      <h1 className="text-[clamp(1.75rem,5vw,2.6rem)]">Everyone has been paid</h1>
      <p className="mt-3 max-w-[60ch]">Three payments, each with its own result. In a real payday, every line links to the transaction on a public explorer. This one was simulated, so there’s nothing to link to.</p>
      <div className="mt-6 grid gap-7">
        {state.people.map((person) => {
          const net = netFor(state, person.id);
          return (
            <section key={person.id} aria-label={`${person.name}’s receipt`}>
              <div className="mb-2 flex items-baseline justify-between gap-4">
                <h2 className="text-xl">{person.name}</h2>
                <NetworkMark network={person.network} />
              </div>
              <Ledger
                rows={[
                  { label: "Allocated", value: <Usdc micro={gross[person.id]} /> },
                  { label: "Delivery fee", value: <Usdc micro={gross[person.id] - net} /> },
                  { label: "Received", value: <Usdc micro={net} />, strong: true },
                ]}
              />
            </section>
          );
        })}
        <section aria-label="Payday total">
          <h2 className="mb-2 text-xl">Payday total</h2>
          <Ledger
            rows={[
              { label: "Sent from Base", value: <Usdc micro={total.gross} /> },
              { label: "Delivery fees", value: <Usdc micro={total.transferFees} /> },
              { label: "Received by the team", value: <Usdc micro={total.net} />, strong: true },
            ]}
          />
        </section>
      </div>
      <button type="button" className="btn btn-primary mt-7 w-full sm:w-auto" onClick={() => dispatch({ type: "go", step: "card" })}>Continue as Maya</button>
    </div>
  );
}

function SplitEditor({ state, dispatch }: StepProps) {
  const [shares, setShares] = useState<Record<PersonId, string>>(
    () => Object.fromEntries(state.people.map((p) => [p.id, formatBps(p.bps)])) as Record<PersonId, string>,
  );
  let amounts: bigint[] | null = null;
  let bps: number[] = [];
  let problem: string | null = null;
  try {
    bps = state.people.map((p) => parsePercent(shares[p.id]));
    amounts = splitByBps(DEMO_TOTAL, bps).amounts;
    if (bps.some((b) => b < 100)) problem = "Give everyone at least 1% so the example delivery fee fits.";
  } catch (error) {
    problem = error instanceof SplitError ? error.message : "Check those percentages.";
  }
  return (
    <form
      className="mt-6 border-t-[1.5px] border-ink pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem) return;
        dispatch({ type: "split", split: { tari: bps[0]!, maya: bps[1]!, leo: bps[2]! } });
      }}
    >
      <h2 className="text-xl">Split 1,200 USDC another way</h2>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {state.people.map((person, i) => (
          <div key={person.id}>
            <label htmlFor={`share-${person.id}`} className="font-medium">{person.name}, %</label>
            <input id={`share-${person.id}`} className="field figures mt-1" inputMode="decimal" autoComplete="off" value={shares[person.id]} aria-invalid={problem ? true : undefined} aria-describedby="split-problem" onChange={(e) => setShares({ ...shares, [person.id]: e.target.value })} />
            <p className="figures mt-1 text-[0.9375rem] text-moss">{amounts ? formatUsdc(amounts[i]!) : "0.00"}</p>
          </div>
        ))}
      </div>
      <p id="split-problem" role="status" className="mt-2 min-h-6 text-brick">{problem}</p>
      <button type="submit" className="btn btn-primary mt-2" disabled={Boolean(problem)}>Start with this split</button>
    </form>
  );
}

export function ResultStep({ state, dispatch }: StepProps) {
  const [editing, setEditing] = useState(false);
  const total = summarize(state);
  const maya = personIn(state, "maya");
  const others = total.people - total.choseSolana;
  const savedIssuance = state.funded && state.funded.issueCents === "0";
  return (
    <div>
      <h1 className="text-[clamp(2.2rem,8vw,3.75rem)]">{total.choseSolana} of {total.people} chose Solana</h1>
      <p className="mt-3 max-w-[58ch]">
        {others === 0 ? "Nobody stayed on Base." : others === total.people ? "Everyone stayed on Base." : `${others === 1 ? "One person" : "Two people"} stayed on Base.`} Your client did the same
        thing either way: one USDC payment on Base.
      </p>
      <div className="mt-6">
        <Ledger
          label="Result"
          rows={[
            { label: "Allocated", value: <Usdc micro={total.gross} /> },
            { label: "Received by the team", value: <Usdc micro={total.net} />, strong: true },
            {
              label: "Added to Maya’s card",
              value: <Usdc micro={total.cardCredit} />,
              note: total.cardCredit ? `Part of what Maya received, plus ${formatUsdc(total.cardCosts)} in card costs.` : maya.network === "base" ? "Maya chose Base." : "Maya skipped the card.",
            },
          ]}
        />
      </div>
      {savedIssuance && (
        <div className="mt-5">
          <Notice tone="good">
            Using the same card again saved Maya <Usdc micro={centsToMicro(EXAMPLE_CARD_PRICING.issueCents)} /> this payday.
          </Notice>
        </div>
      )}
      <div className="mt-7 grid gap-3 sm:flex sm:flex-wrap">
        <button type="button" className="btn btn-primary" onClick={() => dispatch({ type: "secondPayday" })}>
          {state.card ? "Run the next payday with the same card" : "Run the next payday"}
        </button>
        <button type="button" className="btn btn-secondary" aria-expanded={editing} onClick={() => setEditing(!editing)}>Try another split</button>
        <Link href="/impact" className="btn btn-secondary">See verified activity</Link>
        <button type="button" className="btn btn-secondary" onClick={() => dispatch({ type: "reset" })}>Reset example</button>
      </div>
      {editing && <SplitEditor state={state} dispatch={dispatch} />}
      <p className="mt-6 text-[0.9375rem] text-moss">This result comes from the example and isn’t counted in our activity figures.</p>
    </div>
  );
}
