"use client";

import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { demoReducer, guide, initialDemo, leadView, pendingMoves, personIn, restoreDemo, type DemoAction, type DemoState, type Side } from "@/domain/demo";
import { Challenges } from "./challenges";
import { LeadScreen } from "./lead-screen";
import { MayaPhone } from "./maya-phone";

const KEY = "spendable-example";
const FORM = "maya-choice";
type Action = DemoAction | { type: "restore"; state: DemoState };
const reducer = (state: DemoState, action: Action) => (action.type === "restore" ? action.state : demoReducer(state, action));

const STEPS = ["Maya chooses", "You pay", "Maya receives", "Her card, if she wants one"];

export function Demo({ phoneCode }: { phoneCode: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialDemo());
  const [side, setSide] = useState<Side>("maya");
  const loaded = useRef(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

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

  // One timer for each payment’s current step. Starting over drops them all, because none of their keys match any more.
  useEffect(() => {
    const wanted = new Map(pendingMoves(state).map((move) => [move.key, move]));
    for (const [key, timer] of timers.current) {
      if (wanted.has(key)) continue;
      clearTimeout(timer);
      timers.current.delete(key);
    }
    for (const [key, move] of wanted) {
      if (!timers.current.has(key)) timers.current.set(key, setTimeout(() => dispatch(move.action), move.delay));
    }
  }, [state]);
  useEffect(() => {
    const running = timers.current;
    return () => { running.forEach(clearTimeout); running.clear(); };
  }, []);

  const next = guide(state);
  const lead = leadView(state);
  const show = (to: Side) => {
    setSide(to);
    window.scrollTo({ top: 0 });
  };
  // On a phone the result lands below the list, so bring it into view when it appears or when you come back to it.
  const { done } = lead;
  useEffect(() => {
    if (!done || side !== "lead" || window.matchMedia("(min-width: 64rem)").matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("result")?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  }, [done, side]);
  // Each new screen on Maya’s phone starts at its top. Typing and choosing never move the page.
  const mayaScreen = `${state.run}-${state.mayaReady}-${personIn(state, "maya").leg === "received"}-${state.funded !== null}`;
  const lastScreen = useRef(mayaScreen);
  useEffect(() => {
    if (lastScreen.current === mayaScreen) return;
    lastScreen.current = mayaScreen;
    if (side === "maya" && !window.matchMedia("(min-width: 64rem)").matches) window.scrollTo({ top: 0 });
  }, [mayaScreen, side]);
  const here = next.side === side;

  return (
    <div className="mx-auto max-w-[84rem] lg:px-8 lg:pt-3 lg:pb-14">
      <div className="flex items-center justify-between gap-4 px-4 py-1.5 text-[0.9375rem] sm:px-8 lg:px-0">
        <p>
          <strong>Example only.</strong> <span className="text-moss">No real money moves.</span>
        </p>
        <button type="button" className="link min-h-11 shrink-0" onClick={() => { dispatch({ type: "reset" }); show("maya"); }}>Start over</button>
      </div>

      <ol aria-label="Steps" className="steps">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={next.step === i + 1 ? "step" : undefined} data-done={next.step > i + 1 || undefined}>
            <span>{i + 1}. {label}</span>
          </li>
        ))}
      </ol>

      <div className="grid items-start gap-8 lg:mt-5 lg:grid-cols-[24.5rem_minmax(0,1fr)] lg:gap-10">
        <section aria-label="Maya’s phone" className={side === "maya" ? "" : "hidden lg:block"}>
          <h2 className="hidden text-lg lg:block">Maya’s phone</h2>
          <p className="mb-3 hidden text-[0.9375rem] text-moss lg:block">Only she sees this.</p>
          <MayaPhone state={state} dispatch={dispatch} id="demo" form={FORM} />
        </section>
        <section aria-label="Your screen" className={side === "lead" ? "" : "hidden lg:block"}>
          <h2 className="hidden text-lg lg:block">Your screen, as the team lead</h2>
          <p className="mb-3 hidden text-[0.9375rem] text-moss lg:block">You see networks, amounts and payments. What people do with their money is theirs.</p>
          <LeadScreen view={lead} dispatch={dispatch} />
        </section>
      </div>

      <div className="px-4 py-8 sm:px-8 lg:mt-10 lg:p-0">
        <Challenges state={state} dispatch={(action) => { dispatch(action); if (action.type === "split") show("maya"); }} phoneCode={phoneCode} />
      </div>

      {/* Phones show one screen at a time, and one button that is always the right next thing. */}
      <div className="sticky bottom-0 z-10 border-t border-rule bg-white px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-8 lg:hidden">
        <div className="flex items-center justify-between gap-3 text-[0.9375rem]">
          <p><span className="text-moss">You’re looking at</span> <strong>{side === "maya" ? "Maya’s phone" : "your screen"}</strong></p>
          <button type="button" className="link min-h-11 shrink-0" onClick={() => show(side === "maya" ? "lead" : "maya")}>{side === "maya" ? "Your screen" : "Maya’s phone"}</button>
        </div>
        {!here ? (
          <button type="button" className="btn btn-lime w-full" onClick={() => show(next.side)}>{next.handover}</button>
        ) : next.actions === "submit" ? (
          <button type="submit" form={FORM} className="btn btn-primary w-full">{next.label}</button>
        ) : (
          <button type="button" className="btn btn-primary w-full" disabled={next.actions === null} onClick={() => {
            if (!Array.isArray(next.actions)) return;
            next.actions.forEach(dispatch);
            if (next.actions[0]?.type === "secondPayday") show("maya");
          }}>{next.label}</button>
        )}
      </div>
    </div>
  );
}
