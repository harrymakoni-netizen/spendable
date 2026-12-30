"use client";

import { useEffect, useReducer, useRef } from "react";
import {
  allReceived, canReach, demoReducer, grossAmounts, initialDemo, netFor, personIn, restoreDemo, STEPS, type DemoAction, type DemoState,
} from "@/domain/demo";
import { formatUsdc } from "@/domain/money";
import { PayStrip } from "../pay-strip";
import { ApproveStep } from "./approve-step";
import { CardStep } from "./card-step";
import { ChooseStep } from "./choose-step";
import { ReceiptStep, ResultStep } from "./result-steps";

const KEY = "spendable-example";

type Action = DemoAction | { type: "restore"; state: DemoState };
const reducer = (state: DemoState, action: Action) => (action.type === "restore" ? action.state : demoReducer(state, action));

export type StepProps = { state: DemoState; dispatch: (action: DemoAction) => void };

export function Demo() {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialDemo());
  const heading = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);

  // Saved per tab only. Storage can be blocked, so every access is optional.
  useEffect(() => {
    let saved: DemoState | null = null;
    try {
      saved = restoreDemo(sessionStorage.getItem(KEY));
    } catch {}
    if (saved) dispatch({ type: "restore", state: saved });
    loaded.current = true;
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {}
  }, [state]);

  // Each simulated approval settles on its own clock.
  const sending = state.people.filter((p) => p.leg === "sending").map((p) => p.id).join(",");
  useEffect(() => {
    if (!sending) return;
    const timers = sending.split(",").map((id, i) =>
      setTimeout(() => dispatch({ type: "settle", person: id as "tari" | "maya" | "leo" }), 550 + i * 350),
    );
    return () => timers.forEach(clearTimeout);
  }, [sending]);

  const step = `${state.round}:${state.step}`;
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const gross = grossAmounts(state);
  const at = STEPS.findIndex((s) => s.id === state.step);
  const Step = { choose: ChooseStep, approve: ApproveStep, receipt: ReceiptStep, card: CardStep, result: ResultStep }[state.step];

  return (
    <div className="pt-5 sm:pt-8">
      <div className="flex items-center justify-between gap-x-5">
        <p className="text-[0.9375rem] leading-snug">
          <strong className="font-semibold">Example payday.</strong> <span className="text-moss">Everything is simulated. No money moves.</span>
        </p>
        <button type="button" className="link min-h-11 shrink-0" onClick={() => dispatch({ type: "reset" })}>Reset example</button>
      </div>

      <nav aria-label="Progress" className="mt-2">
        <ol className="flex border-b-[1.5px] border-ink">
          {STEPS.map((s, i) => {
            const reachable = canReach(state, s.id);
            return (
              <li key={s.id} className="flex-1">
                <button
                  type="button"
                  disabled={!reachable}
                  aria-current={s.id === state.step ? "step" : undefined}
                  onClick={() => dispatch({ type: "go", step: s.id })}
                  className={`min-h-11 w-full px-0.5 text-[0.9375rem] sm:text-base ${
                    s.id === state.step ? "bg-ink font-semibold text-paper" : i < at || reachable ? "font-medium" : "text-moss"
                  }`}
                >
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-7 grid gap-x-14 gap-y-10 lg:grid-cols-[1.35fr_1fr]">
        <div ref={heading} tabIndex={-1} className="min-w-0 outline-none">
          <Step state={state} dispatch={dispatch} />
        </div>
        <aside aria-label="This payday" className={`min-w-0 lg:order-none lg:sticky lg:top-8 lg:block lg:self-start ${state.step === "approve" ? "order-first" : "hidden"}`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-xl">Website redesign</h2>
            <p className="text-moss">{state.round > 1 ? `Payday ${state.round}` : "1,200 USDC on Base"}</p>
          </div>
          <div className="mt-3 pb-3">
            <PayStrip
              label="How this payday is split"
              stubs={state.people.map((p) => ({
                id: p.id,
                name: p.name,
                gross: gross[p.id],
                network: p.network,
                torn: p.leg === "received",
                note: p.leg === "sending" ? "Sending" : p.leg === "failed" ? "Failed" : p.leg === "received" ? "Received" : undefined,
              }))}
            />
          </div>
          <p className="mt-3 text-[0.9375rem] text-moss" aria-live="polite">
            {allReceived(state)
              ? `Everyone has been paid. ${state.people.map((p) => `${p.name} received ${formatUsdc(netFor(state, p.id))}`).join(", ")}.`
              : personIn(state, "maya").network
                ? "Each stub is its own payment. It tears off once that person has been paid."
                : "Tari chose Solana and Leo chose Base. Maya hasn’t decided yet."}
          </p>
        </aside>
      </div>
    </div>
  );
}
