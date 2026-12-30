"use client";

import { allReceived, grossAmounts, netFor, type DemoPerson } from "@/domain/demo";
import { NetworkMark, Usdc } from "../ui";
import type { StepProps } from "./demo";

const LEG_TEXT: Record<DemoPerson["leg"], string> = {
  waiting: "Waiting for your approval",
  sending: "Sending",
  failed: "This payment failed. No money left your wallet, and the others aren’t affected.",
  received: "Received",
};

export function ApproveStep({ state, dispatch }: StepProps) {
  const gross = grossAmounts(state);
  const open = state.people.filter((p) => p.leg === "waiting" || p.leg === "failed");
  const done = allReceived(state);
  const started = state.people.some((p) => p.leg !== "waiting");

  return (
    <div>
      <p className="text-moss">You’re now the team lead. In a real payday this is a different person with their own sign-in.</p>
      <h1 className="mt-2 text-[clamp(1.75rem,5vw,2.6rem)]">{done ? "All three payments arrived" : "Approve three payments"}</h1>
      <p className="mt-3 max-w-[60ch]">
        Each one is signed separately in your wallet, so one can arrive while another waits. You see each person’s network and address, but not what they plan
        to do with the money.
      </p>

      <ul className="mt-7 border-t-[1.5px] border-ink">
        {state.people.map((person) => (
          <li key={person.id} className="grid gap-x-4 gap-y-2 border-b border-rule py-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 sm:justify-start">
                <span className="text-lg font-semibold">{person.name}</span>
                <Usdc micro={gross[person.id]} className="text-xl" />
              </p>
              <p className="mt-0.5 flex flex-wrap gap-x-4 text-[0.9375rem]">
                <NetworkMark network={person.network} />
                <span className="figures text-moss">
                  receives <Usdc micro={netFor(state, person.id)} className="font-sans!" />
                </span>
              </p>
              <p role="status" className={`mt-1 text-[0.9375rem] ${person.leg === "failed" ? "text-brick" : person.leg === "received" ? "font-semibold" : "text-moss"}`}>
                {LEG_TEXT[person.leg]}
              </p>
            </div>
            {person.leg !== "received" && (
              <button
                type="button"
                className="btn btn-secondary btn-small w-full sm:w-auto"
                disabled={person.leg === "sending"}
                onClick={() => dispatch({ type: "approve", person: person.id })}
              >
                {person.leg === "failed" ? `Try ${person.name} again` : `Simulate ${person.name}’s approval`}
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {done ? (
          <button type="button" className="btn btn-primary" onClick={() => dispatch({ type: "go", step: "receipt" })}>See the receipt</button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={open.length === 0} onClick={() => open.forEach((p) => dispatch({ type: "approve", person: p.id }))}>
            {open.length === 3 ? "Simulate all three approvals" : "Simulate the rest"}
          </button>
        )}
      </div>

      {!started && (
        <fieldset className="mt-9 border-t-[1.5px] border-rule pt-5">
          <legend className="sr-only">Change the example</legend>
          <p className="font-semibold">Change the example</p>
          <p className="text-[0.9375rem] text-moss">In a real payday, Tari and Leo would each choose for themselves.</p>
          <div className="mt-2 grid gap-1 sm:max-w-md">
            {state.people.filter((p) => p.id !== "maya").map((person) => (
              <div key={person.id} role="radiogroup" aria-label={`${person.name}’s network`} className="flex items-center justify-between gap-3">
                <span aria-hidden="true">{person.name}</span>
                <span className="flex">
                  {(["base", "solana"] as const).map((network) => (
                    <label key={network} className="flex min-h-11 items-center gap-2 px-3">
                      <input type="radio" name={`example-${person.id}`} className="size-5 accent-ink" checked={person.network === network} onChange={() => dispatch({ type: "choose", person: person.id, network })} />
                      {network === "base" ? "Base" : "Solana"}
                    </label>
                  ))}
                </span>
              </div>
            ))}
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 accent-ink" checked={state.failLeoOnce} onChange={(e) => dispatch({ type: "failLeo", on: e.target.checked })} />
              Make Leo’s payment fail the first time
            </label>
          </div>
        </fieldset>
      )}
    </div>
  );
}
