import type { ReactNode } from "react";
import { Tick } from "./ui";

export type TimelineStep = { label: string; state: "done" | "now" | "next" | "problem"; detail?: ReactNode };

const SAID = { done: "Done: ", now: "Happening now: ", next: "Not yet: ", problem: "Problem: " };

/** Where a payment has got to. Each mark is a different shape, so colour isn’t needed to read it. */
export function Timeline({ steps, label }: { steps: TimelineStep[]; label: string }) {
  return (
    <ol aria-label={label} className="timeline">
      {steps.map((step) => (
        <li key={step.label} data-state={step.state}>
          <span aria-hidden="true" className="mark">{step.state === "done" ? <Tick className="size-3" /> : step.state === "problem" ? "!" : null}</span>
          <div className="min-w-0">
            <p className={step.state === "next" ? "text-moss" : "font-[600]"}><span className="sr-only">{SAID[step.state]}</span>{step.label}</p>
            {step.detail && <div className="text-[0.9375rem] text-moss">{step.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
