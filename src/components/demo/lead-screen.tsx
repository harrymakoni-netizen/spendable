"use client";

import Link from "next/link";
import { useState } from "react";
import { allReceived, canPay, DEMO_TOTAL, grossAmounts, netFor, personIn, summarize, type DemoPerson, type DemoState, type PersonId } from "@/domain/demo";
import { centsToMicro, formatUsdc } from "@/domain/money";
import { EXAMPLE_CARD_PRICING } from "@/domain/quote";
import { formatBps, parsePercent, splitByBps, SplitError } from "@/domain/split";
import { PayBar } from "../pay-bar";
import { NetworkMark, NetworkSwitch, Notice, Tick, Usdc } from "../ui";
import type { ScreenProps } from "./demo";

function statusOf(state: DemoState, person: DemoPerson): string {
  if (person.leg === "sending") return "Sending";
  if (person.leg === "received") return "Paid";
  if (person.leg === "failed") return "Failed. No money left your wallet";
  if (person.id === "maya" && !state.mayaReady) return "Still choosing";
  return "Ready to pay";
}

export function LeadScreen(props: ScreenProps) {
  const { state, dispatch, onSwitch } = props;
  const gross = grossAmounts(state);
  const payable = state.people.filter((p) => canPay(state, p.id));
  const done = allReceived(state);
  const started = state.people.some((p) => p.leg !== "waiting");
  const mayaChoosing = personIn(state, "maya").leg === "waiting" && !state.mayaReady;

  return (
    <div className="panel rounded-none! lg:rounded-lg!">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h2 className="text-[1.75rem]">Website redesign</h2>
          <p className="mt-1 text-moss">Paid by your client on Base{state.round > 1 ? `, payday ${state.round}` : ""}</p>
        </div>
        <p className="money text-[2.25rem] leading-none font-[700] tracking-[-0.045em]">{formatUsdc(DEMO_TOTAL)} <span className="text-lg tracking-normal">USDC</span></p>
      </div>

      <div className="mt-5">
        <PayBar
          label="How this payday is split"
          slices={state.people.map((p) => ({ id: p.id, name: p.name, gross: gross[p.id], network: p.id === "maya" && !state.mayaReady ? null : p.network, paid: p.leg === "received" }))}
        />
      </div>

      <table className="mt-5 w-full border-collapse text-left">
        <caption className="sr-only">Payments</caption>
        <thead className="text-[0.875rem] text-moss max-sm:sr-only">
          <tr>
            <th scope="col" className="pb-1 font-[480]">Person</th>
            <th scope="col" className="pb-1 font-[480]">Network</th>
            <th scope="col" className="pb-1 text-right font-[480]">Share</th>
            <th scope="col" className="pb-1 text-right font-[480]">Fee</th>
            <th scope="col" className="pb-1 text-right font-[480]">Receives</th>
            <th scope="col" className="w-32 pb-1"><span className="sr-only">Payment</span></th>
          </tr>
        </thead>
        <tbody className="rows">
          {state.people.map((person) => {
            const known = person.id !== "maya" || state.mayaReady;
            const net = netFor(state, person.id);
            return (
              <tr key={person.id} data-testid={`row-${person.id}`} className="max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-4 max-sm:py-3 sm:h-[4.75rem]">
                <th scope="row" className="pr-3 font-[380]">
                  <span className="block text-[1.0625rem] font-[640]">{person.name}</span>
                  <span role="status" className={`block text-[0.875rem] ${person.leg === "failed" ? "text-brick" : "text-moss"}`}>{statusOf(state, person)}</span>
                </th>
                <td className="pr-3 max-sm:order-3 max-sm:text-[0.9375rem]">{known ? <NetworkMark network={person.network} /> : <NetworkMark network={null} />}</td>
                <td className="money text-right max-sm:hidden">{formatUsdc(gross[person.id])}</td>
                <td className="money text-right max-sm:hidden">{known ? formatUsdc(gross[person.id] - net) : ""}</td>
                <td className="money text-right font-[640] max-sm:order-2">
                  <span className="sr-only sm:hidden">Receives </span>{known ? formatUsdc(net) : formatUsdc(gross[person.id])}
                  {known && net !== gross[person.id] && <span className="block text-[0.875rem] font-[380] text-moss sm:hidden">of {formatUsdc(gross[person.id])}</span>}
                </td>
                <td className="text-right max-sm:order-4 max-sm:col-span-2 sm:pl-4">
                  {person.leg === "received" ? (
                    <span className="inline-flex items-center justify-end gap-1.5 font-[620] max-sm:hidden"><Tick /> Paid</span>
                  ) : (
                    <button type="button" className="btn btn-secondary btn-small max-sm:mt-2.5 max-sm:w-full sm:w-full" disabled={!canPay(state, person.id)} onClick={() => dispatch({ type: "approve", person: person.id })}>
                      {person.leg === "sending" ? "Sending" : person.leg === "failed" ? `Retry ${person.name}` : `Pay ${person.name}`}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {done ? (
        <Result {...props} />
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          {payable.length > 1 && (
            <button type="button" className="btn btn-primary max-sm:w-full" onClick={() => payable.forEach((p) => dispatch({ type: "approve", person: p.id }))}>
              {payable.length === 3 ? "Pay all three" : `Pay ${payable.map((p) => p.name).join(" and ")}`}
            </button>
          )}
          {mayaChoosing && <p className="text-[0.9375rem] text-moss">Maya is choosing on her phone. You can pay the others now or wait.</p>}
          {mayaChoosing && <button type="button" className="btn btn-primary w-full lg:hidden" onClick={onSwitch}>Choose as Maya</button>}
        </div>
      )}
      {!done && <ChangeExample key={`${state.round}-${started}`} {...props} started={started} />}
    </div>
  );
}

function Result({ state, dispatch, onSwitch }: ScreenProps) {
  const [editing, setEditing] = useState(false);
  const total = summarize(state);
  const maya = personIn(state, "maya");
  return (
    <div className="mt-6 rounded-lg bg-mist p-5 sm:p-7">
      <h2 className="text-[clamp(2rem,7vw,3.25rem)]">{total.choseSolana} of {total.people} chose Solana</h2>
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {[
          ["Sent from Base", total.gross],
          ["Delivery fees", total.transferFees],
          ["Received by the team", total.net],
          ["Now on Maya’s card", total.cardCredit],
        ].map(([label, micro]) => (
          <div key={label as string}>
            <dt className="text-[0.875rem] text-moss">{label as string}</dt>
            <dd className="money text-[1.375rem] font-[660] tracking-[-0.03em]">{formatUsdc(micro as bigint)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[0.875rem] text-moss">
        {total.cardCredit ? `The card money is part of what Maya received, and cost her ${formatUsdc(total.cardCosts)} more in card fees.` : maya.network === "solana" && !state.cardSkipped ? "Maya can still put some on a card." : "Your client did nothing differently."}
      </p>
      {state.funded?.issueCents === "0" && <div className="mt-4"><Notice tone="good">Reusing her card saved Maya <Usdc micro={centsToMicro(EXAMPLE_CARD_PRICING.issueCents)} /> this payday.</Notice></div>}
      {maya.network === "solana" && !state.funded && !state.cardSkipped && <button type="button" className="btn btn-lime mt-4 w-full lg:hidden" onClick={onSwitch}>See what Maya got</button>}
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary max-sm:w-full" onClick={() => { dispatch({ type: "secondPayday" }); if (window.matchMedia("(max-width: 63.99rem)").matches) onSwitch?.(); }}>Run the next payday</button>
        <button type="button" className="btn bg-white hover:bg-rule max-sm:w-full" aria-expanded={editing} onClick={() => setEditing(!editing)}>Try another split</button>
        <Link href="/impact" className="btn bg-white hover:bg-rule max-sm:w-full">See verified activity</Link>
      </div>
      {editing && <SplitEditor state={state} dispatch={dispatch} />}
    </div>
  );
}

function ChangeExample({ state, dispatch, id, started }: ScreenProps & { started: boolean }) {
  return (
    <details className="mt-6 rounded-md bg-mist px-4">
      <summary className="min-h-12 content-center text-[0.9375rem] font-[560]">Change this example</summary>
      <div className="grid gap-4 pb-5">
        {!started && (["tari", "leo"] as const).map((who) => {
          const person = personIn(state, who);
          return (
            <div key={who} className="flex max-w-md items-center justify-between gap-4 [&_.switch]:bg-white">
              <span aria-hidden="true">{person.name} chose</span>
              <NetworkSwitch name={`${id}-${who}`} label={`${person.name}’s network`} value={person.network} onChange={(network) => dispatch({ type: "choose", person: who, network })} />
            </div>
          );
        })}
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" checked={state.failLeoOnce} disabled={personIn(state, "leo").leg !== "waiting"} onChange={(e) => dispatch({ type: "failLeo", on: e.target.checked })} />
          Make Leo’s payment fail the first time
        </label>
        <SplitEditor state={state} dispatch={dispatch} />
      </div>
    </details>
  );
}

function SplitEditor({ state, dispatch }: Pick<ScreenProps, "state" | "dispatch">) {
  const [shares, setShares] = useState<Record<PersonId, string>>(() => Object.fromEntries(state.people.map((p) => [p.id, formatBps(p.bps)])) as Record<PersonId, string>);
  let amounts: bigint[] | null = null;
  let bps: number[] = [];
  let problem: string | null = null;
  try {
    bps = state.people.map((p) => parsePercent(shares[p.id]));
    amounts = splitByBps(DEMO_TOTAL, bps).amounts;
    if (bps.some((b) => b < 100)) problem = "Give everyone at least 1%, so the example delivery fee fits.";
  } catch (error) {
    problem = error instanceof SplitError ? error.message : "Check those percentages.";
  }
  return (
    <form
      className="mt-2 max-w-lg"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) dispatch({ type: "split", split: { tari: bps[0]!, maya: bps[1]!, leo: bps[2]! } });
      }}
    >
      <div className="grid grid-cols-3 gap-2.5">
        {state.people.map((person, i) => (
          <div key={person.id}>
            <label htmlFor={`share-${person.id}`} className="text-[0.9375rem] font-[560]">{person.name}, %</label>
            <input id={`share-${person.id}`} className="field money mt-1" inputMode="decimal" autoComplete="off" value={shares[person.id]} aria-invalid={problem ? true : undefined} aria-describedby="split-problem" onChange={(e) => setShares({ ...shares, [person.id]: e.target.value })} />
            <p className="money mt-1 text-[0.875rem] text-moss">{amounts ? formatUsdc(amounts[i]!) : " "}</p>
          </div>
        ))}
      </div>
      <p id="split-problem" role="status" className="mt-1 text-[0.9375rem] text-brick">{problem}</p>
      <button type="submit" className="btn btn-primary btn-small mt-3" disabled={Boolean(problem)}>Start again with this split</button>
    </form>
  );
}
