"use client";

import Link from "next/link";
import type { DemoAction, LeadPerson, LeadView } from "@/domain/demo";
import { formatUsdc } from "@/domain/money";
import { senderText } from "@/domain/progress";
import { PayBar } from "../pay-bar";
import { NetworkMark, Simulated, Tick } from "../ui";

/** Everything a lead can press. None of Maya’s own actions are here. */
export type LeadAction = Extract<DemoAction, { type: "approve" | "check" | "secondPayday" }>;
type Props = { view: LeadView; dispatch: (action: LeadAction) => void };

function PayButton({ person, dispatch }: { person: LeadPerson; dispatch: Props["dispatch"] }) {
  const look = "btn btn-secondary btn-small sm:w-full";
  if (person.stage === "received") return <span className="inline-flex min-h-11 items-center justify-end gap-1.5 font-[620]"><Tick /> Paid</span>;
  if (person.stage === "unknown") return <button type="button" className={look} onClick={() => dispatch({ type: "check", person: person.id })}>Check again</button>;
  const moving = ["signing", "submitted", "confirming"].includes(person.stage);
  return (
    <button type="button" className={look} disabled={!person.canPay} onClick={() => dispatch({ type: "approve", person: person.id })}>
      {moving ? "In progress" : person.stage === "failed" ? `Retry ${person.name}` : `Pay ${person.name}`}
    </button>
  );
}

export function LeadScreen({ view, dispatch }: Props) {
  const payable = view.people.filter((p) => p.canPay);
  const allFailed = payable.every((p) => p.stage === "failed");
  return (
    <div className="panel rounded-none! lg:rounded-lg!">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <Simulated />
          <h2 className="mt-1.5 text-[1.75rem]">Website redesign</h2>
          <p className="mt-1 text-moss">Paid by your client on Base{view.round > 1 ? `, payday ${view.round}` : ""}</p>
        </div>
        <p className="money text-[2.25rem] leading-none font-[700] tracking-[-0.045em]">{formatUsdc(view.total)} <span className="text-lg tracking-normal">USDC</span></p>
      </div>

      <div className="mt-4 sm:mt-5">
        <PayBar label="How this payday is split" slices={view.people.map((p) => ({ id: p.id, name: p.name, gross: p.gross, network: p.network, paid: p.stage === "received" }))} />
      </div>

      <table className="mt-3 w-full border-collapse text-left sm:mt-5">
        <caption className="sr-only">Payments</caption>
        <thead className="text-[0.875rem] text-moss max-sm:sr-only">
          <tr>
            <th scope="col" className="pb-1 font-[480]">Person</th>
            <th scope="col" className="pb-1 font-[480]">Network</th>
            <th scope="col" className="pb-1 text-right font-[480]">Share</th>
            <th scope="col" className="pb-1 pl-5 text-right font-[480]">Fee</th>
            <th scope="col" className="pb-1 text-right font-[480]">Receives</th>
            <th scope="col" className="w-34 pb-1"><span className="sr-only">Payment</span></th>
          </tr>
        </thead>
        <tbody className="rows">
          {view.people.map((person) => (
            <tr key={person.id} data-testid={`row-${person.id}`} className="max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:gap-x-4 max-sm:py-2 sm:h-[5.25rem]">
              <th scope="row" className="pr-3 font-[380]">
                <span className="block text-[1.0625rem] font-[640]">{person.name}</span>
                <span role="status" className={`block text-[0.875rem] ${["failed", "paused", "unknown"].includes(person.stage) ? "text-brick" : "text-moss"}`}>{senderText(person.stage, person.network)}</span>
              </th>
              <td className="pr-3 max-sm:order-3 max-sm:text-[0.9375rem]"><NetworkMark network={person.network} /></td>
              <td className="money text-right max-sm:hidden">{formatUsdc(person.gross)}</td>
              <td className="money pl-5 text-right max-sm:hidden">{person.fee === null ? "" : formatUsdc(person.fee)}</td>
              <td className="money text-right font-[640] max-sm:order-2">
                <span className="sr-only sm:hidden">Receives </span>{formatUsdc(person.net ?? person.gross)}
                {person.fee ? <span className="block text-[0.875rem] font-[380] text-moss sm:hidden">of {formatUsdc(person.gross)}</span> : null}
                {person.minimum !== null && person.minimum !== person.gross && <span className="block text-[0.875rem] font-[380] text-moss max-sm:hidden">agreed to {formatUsdc(person.minimum)} or more</span>}
              </td>
              <td className="text-right max-sm:order-4 sm:pl-4"><PayButton person={person} dispatch={dispatch} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {view.people.filter((p) => p.stage === "paused").map((p) => (
        <p key={p.id} role="alert" className="mt-4 rounded-md bg-brickwash px-4 py-3 text-[0.9375rem] text-brick">
          <strong>{p.name}’s payment is paused at {formatUsdc(p.net!)}.</strong> The delivery fee went up, and {p.name} agreed to at least {formatUsdc(p.minimum!)}. You can’t pay until {p.name} says yes again.
        </p>
      ))}

      {view.done ? (
        <Result view={view} dispatch={dispatch} />
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          {payable.length > 1 && (
            <button type="button" className="btn btn-primary max-lg:hidden" onClick={() => payable.forEach((p) => dispatch({ type: "approve", person: p.id }))}>
              {payable.length === 3 ? "Pay all three" : `${allFailed ? "Retry" : "Pay"} ${payable.map((p) => p.name).join(" and ")}`}
            </button>
          )}
          {view.settled.people > 0 && (
            <p aria-label="Paid so far" role="group">Paid so far: <strong className="money">{formatUsdc(view.settled.net)} USDC</strong> <span className="text-moss">to {view.settled.people} of {view.people.length}</span></p>
          )}
          {view.people.some((p) => p.stage === "undecided") && <p className="text-[0.9375rem] text-moss">Maya is choosing on her phone. You can pay the others now or wait.</p>}
        </div>
      )}
    </div>
  );
}

/** The editor sits with the visitor’s other controls, because a real lead couldn’t change a payday that’s been paid. */
function openSplit() {
  const editor = document.getElementById("change-team");
  if (!(editor instanceof HTMLDetailsElement)) return;
  editor.open = true;
  editor.scrollIntoView({ block: "center" });
  editor.querySelector("input")?.focus({ preventScroll: true });
}

function Result({ view, dispatch }: Props) {
  return (
    <div id="result" className="mt-6 scroll-mt-4 rounded-lg bg-mist p-5 sm:p-7">
      <h2 className="text-[clamp(2rem,7vw,3.25rem)]">{view.choseSolana} of {view.people.length} chose Solana</h2>
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        {([["Sent from Base", view.settled.gross], ["Delivery fees", view.settled.fees], ["Received by the team", view.settled.net]] as const).map(([label, micro]) => (
          <div key={label}>
            <dt className="text-[0.875rem] text-moss">{label}</dt>
            <dd className="money text-[1.375rem] font-[660] tracking-[-0.03em]">{formatUsdc(micro)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[0.9375rem] text-moss">Your client did nothing differently.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary max-lg:hidden" onClick={() => dispatch({ type: "secondPayday" })}>Run the next payday</button>
        <button type="button" className="btn bg-white hover:bg-rule max-sm:w-full" onClick={openSplit}>Try another split</button>
        <Link href="/verify" className="btn bg-white hover:bg-rule max-sm:w-full">See how to verify it</Link>
      </div>
    </div>
  );
}
