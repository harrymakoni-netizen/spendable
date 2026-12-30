"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { allReceived, demoReducer, initialDemo, personIn, restoreDemo, type DemoAction, type DemoState } from "@/domain/demo";
import { LeadScreen } from "./lead-screen";
import { MayaPhone } from "./maya-phone";

const KEY = "spendable-example";
type Action = DemoAction | { type: "restore"; state: DemoState };
const reducer = (state: DemoState, action: Action) => (action.type === "restore" ? action.state : demoReducer(state, action));

export type ScreenProps = {
  state: DemoState;
  dispatch: (action: DemoAction) => void;
  /** Keeps form names apart when a screen appears more than once on a page. */
  id: string;
  /** Phones show one screen at a time, so each side can hand over to the other. */
  onSwitch?: () => void;
};

type Side = "maya" | "lead";

export function Demo() {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialDemo());
  const [side, setSide] = useState<Side>("maya");
  const [seen, setSeen] = useState({ maya: "", lead: "" });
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

  const sending = state.people.filter((p) => p.leg === "sending").map((p) => p.id).join(",");
  useEffect(() => {
    if (!sending) return;
    const timers = sending.split(",").map((id, i) => setTimeout(() => dispatch({ type: "settle", person: id as "tari" | "maya" | "leo" }), 700 + i * 380));
    return () => timers.forEach(clearTimeout);
  }, [sending]);

  // What each side would want to know about. The tab gets a dot until it’s been looked at.
  const news = { maya: `${state.round}${personIn(state, "maya").leg === "received"}`, lead: `${state.round}${state.mayaReady}` };
  const show = (next: Side) => {
    setSeen((now) => ({ ...now, [side]: news[side], [next]: news[next] }));
    setSide(next);
    window.scrollTo({ top: 0 });
  };
  const unread = (which: Side) =>
    which !== side && seen[which] !== news[which] && (which === "maya" ? personIn(state, "maya").leg === "received" && !state.funded : state.mayaReady && !allReceived(state));

  return (
    <div className="mx-auto max-w-[84rem] lg:px-8 lg:pt-3 lg:pb-16">
      <div className="flex items-center justify-between gap-4 px-4 py-2 text-[0.9375rem] sm:px-8 lg:px-0">
        <p>
          <strong>Example only.</strong> <span className="text-moss">No real money moves.</span>
        </p>
        <button type="button" className="link min-h-11 shrink-0" onClick={() => { dispatch({ type: "reset" }); show("maya"); }}>Start over</button>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[24.5rem_minmax(0,1fr)] lg:gap-10">
        <section aria-label="Maya’s phone" className={side === "maya" ? "" : "hidden lg:block"}>
          <h2 className="mb-3 hidden text-lg lg:block">Maya’s phone</h2>
          <MayaPhone state={state} dispatch={dispatch} id="demo" onSwitch={() => show("lead")} />
        </section>
        <section aria-label="Your screen" className={side === "lead" ? "" : "hidden lg:block"}>
          <h2 className="mb-3 hidden text-lg lg:block">Your screen, as the team lead</h2>
          <LeadScreen state={state} dispatch={dispatch} id="demo" onSwitch={() => show("maya")} />
        </section>
      </div>

      <nav aria-label="Switch screen" className="sticky bottom-0 z-10 grid grid-cols-2 gap-2 border-t border-rule bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
        {([["maya", "Maya’s phone"], ["lead", "Your screen"]] as const).map(([which, label]) => (
          <button
            key={which}
            type="button"
            aria-pressed={side === which}
            onClick={() => show(which)}
            className={`min-h-12 rounded-md font-[600] ${side === which ? "bg-ink text-white" : "bg-mist"}`}
          >
            {label}
            {unread(which) && <><span aria-hidden="true" className="ml-2 inline-block size-2.5 rounded-full bg-lime ring-2 ring-ink" /><span className="sr-only">, something new</span></>}
          </button>
        ))}
      </nav>
    </div>
  );
}
