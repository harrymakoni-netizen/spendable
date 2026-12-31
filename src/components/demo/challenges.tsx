"use client";

import { useState, type ReactNode } from "react";
import { allReceived, DEMO_TOTAL, personIn, RAISED_FEE, stageFor, USUAL_FEE, type DemoAction, type DemoState, type PersonId } from "@/domain/demo";
import { formatUsdc } from "@/domain/money";
import { formatBps, parsePercent, splitByBps, SplitError } from "@/domain/split";
import { NetworkSwitch } from "../ui";

type Props = { state: DemoState; dispatch: (action: DemoAction) => void };

/** Controls for the visitor, kept outside both screens because neither Maya nor the lead would have them. */
export function Challenges({ state, dispatch, phoneCode }: Props & { phoneCode: ReactNode }) {
  const started = state.people.some((p) => p.leg !== "waiting");
  return (
    <section aria-labelledby="break-it" className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h2 id="break-it" className="text-[1.75rem]">Try to break it</h2>
        <p className="mt-1 text-moss">Optional. Real paydays go wrong, so see what happens to the money when this one does.</p>
        <div className="mt-4 rows">
          <FeeChallenge state={state} dispatch={dispatch} />
          <Challenge
            label="Make Leo’s payment fail the first time" checked={state.failLeoOnce} disabled={personIn(state, "leo").leg !== "waiting"}
            onChange={(on) => dispatch({ type: "failLeo", on })}
          >
            Tari and Maya are still paid, once each. You retry Leo alone.
          </Challenge>
          <Challenge
            label="Lose contact while Maya’s payment is moving" checked={state.loseMayaOnce} disabled={!["waiting", "signing"].includes(personIn(state, "maya").leg)}
            onChange={(on) => dispatch({ type: "loseMaya", on })}
          >
            It might have gone through, so you can check on it but not send it again.
          </Challenge>
        </div>
        <details id="change-team" className="mt-4 rounded-md bg-white px-4 sm:px-5">
          <summary className="min-h-12 content-center font-[620]">Change the team</summary>
          <div className="grid gap-3 pb-5">
            {(["tari", "leo"] as const).map((who) => {
              const person = personIn(state, who);
              if (person.leg !== "waiting") return null;
              return (
                <div key={who} className="flex max-w-md items-center justify-between gap-4">
                  <span aria-hidden="true">{person.name} chose</span>
                  <NetworkSwitch name={`team-${who}`} label={`${person.name}’s network`} value={person.network} onChange={(network) => dispatch({ type: "choose", person: who, network })} />
                </div>
              );
            })}
            <SplitEditor key={`${state.run}-${started}`} state={state} dispatch={dispatch} />
          </div>
        </details>
      </div>
      {phoneCode}
    </section>
  );
}

function FeeChallenge({ state, dispatch }: Props) {
  const raised = BigInt(state.feeMicro) > USUAL_FEE;
  const maya = stageFor(state, "maya");
  const done = allReceived(state);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1 basis-72">
        <p id="fee-label" className="font-[620]">Raise the delivery fee after Maya agrees</p>
        <p className="text-[0.9375rem] text-moss" role="status">
          {done ? "Everyone has been paid, so the fee can’t touch them now."
            : maya === "paused" ? "Maya’s payment is paused. Others can still be paid. Ask her again, or put the fee back."
              : maya === "undecided" ? "Let Maya choose Solana first. Then raise it and see who gets protected."
                : personIn(state, "maya").network === "base" ? "Maya chose Base, so this fee doesn’t reach her."
                  : maya === "with_sender" && raised ? "Maya agreed to this fee, so her payment can go ahead."
                    : maya === "with_sender" ? `She agreed to at least ${formatUsdc(BigInt(personIn(state, "maya").minMicro!))}. See what happens if she’d get less.`
                      : "Maya’s payment is already approved, so its fee is fixed."}
        </p>
      </div>
      <span role="radiogroup" aria-labelledby="fee-label" className="switch bg-white!">
        {[USUAL_FEE, RAISED_FEE].map((micro) => (
          <label key={micro.toString()} className="is-base">
            <input type="radio" name="fee" disabled={done} checked={BigInt(state.feeMicro) === micro} onChange={() => dispatch({ type: "setFee", micro })} />
            {formatUsdc(micro)}
          </label>
        ))}
      </span>
    </div>
  );
}

function Challenge({ label, checked, disabled, onChange, children }: { label: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className={`flex items-start gap-3 py-4 ${disabled ? "text-moss" : ""}`}>
      <input type="checkbox" className="mt-0.5 size-6 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span>
        <span className="block font-[620]">{label}</span>
        <span className="block text-[0.9375rem] text-moss">{children}</span>
      </span>
    </label>
  );
}

function SplitEditor({ state, dispatch }: Props) {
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
