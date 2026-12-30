"use client";

import { useState } from "react";
import { formatUsdc, parseUsdc, sum } from "@/domain/money";
import { EXAMPLE_SOLANA_TRANSFER_MICRO, type Network } from "@/domain/quote";
import { NetworkSwitch } from "./ui";

const PEOPLE = [
  { id: "tari", name: "Tari", work: "Development", gross: parseUsdc("600"), share: 50 },
  { id: "maya", name: "Maya", work: "Design", gross: parseUsdc("360"), share: 30 },
  { id: "leo", name: "Leo", work: "Copywriting", gross: parseUsdc("240"), share: 20 },
];

/** The whole idea in one object: a single payment, cut three ways, each piece switchable. */
export function HeroBar() {
  const [choices, setChoices] = useState<Record<string, Network>>({ tari: "solana", maya: "base", leo: "base" });
  const gross = sum(PEOPLE.map((p) => p.gross));
  const fees = EXAMPLE_SOLANA_TRANSFER_MICRO * BigInt(PEOPLE.filter((p) => choices[p.id] === "solana").length);
  return (
    <section aria-label="Payment preview">
      <ul className="flex flex-col gap-[5px] lg:h-[17rem] lg:flex-row lg:gap-0 lg:[--cut:10.88rem]">
        {PEOPLE.map((person, i) => {
          const solana = choices[person.id] === "solana";
          return (
            <li
              key={person.id}
              style={{ "--share": person.share } as React.CSSProperties}
              className={`hero-slice relative flex min-w-0 items-center justify-between gap-3 px-4 py-4 transition-colors duration-200 sm:px-8 lg:flex-col lg:items-start lg:justify-between lg:py-7 ${solana ? "bg-lime text-ink" : "bg-ink text-white"} ${i > 0 ? "lg:-ml-[10.55rem]" : ""}`}
              data-at={i === 0 ? "first" : i === PEOPLE.length - 1 ? "last" : "middle"}
            >
              <div className="lg:order-2">
                <p className="leading-tight font-[620]">{person.name}<span className="font-[380]">, {person.work.toLowerCase()}</span></p>
                <p className="money text-[clamp(2rem,9.5vw,2.75rem)] leading-none font-[720] tracking-[-0.055em] lg:mt-1 lg:text-[clamp(3rem,4.6vw,4.5rem)]">{formatUsdc(person.gross)}</p>
              </div>
              <div className={`lg:order-1 lg:self-start ${solana ? "[&_.switch]:bg-white/45" : "[&_.switch]:bg-inkhover [&_.switch_label:first-child:has(input:checked)]:text-ink [&_.switch_label:first-child:has(input:checked)::before]:bg-white"} ${i > 0 ? "lg:pl-[4.25rem]" : ""} [&_.switch_label.is-solana:has(input:checked)::before]:bg-white`}>
                <NetworkSwitch name={`hero-${person.id}`} label={`Where ${person.name} gets paid`} value={choices[person.id]!} onChange={(network) => setChoices((now) => ({ ...now, [person.id]: network }))} />
              </div>
            </li>
          );
        })}
      </ul>
      <div aria-live="polite" className="mx-auto flex max-w-[84rem] flex-wrap justify-between gap-x-8 gap-y-1 px-4 pt-4 text-[0.9375rem] sm:px-8 lg:text-base">
        <p>Client pays <strong className="money">{formatUsdc(gross)} USDC</strong> on Base</p>
        <p>Team receives <strong className="money">{formatUsdc(gross - fees)} USDC</strong> after <span className="money">{formatUsdc(fees)}</span> in example delivery fees</p>
      </div>
    </section>
  );
}
