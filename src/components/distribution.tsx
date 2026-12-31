"use client";

import { useState, type CSSProperties } from "react";
import { formatUsdc, parseUsdc, sum } from "@/domain/money";
import { EXAMPLE_SOLANA_TRANSFER_MICRO, type Network } from "@/domain/quote";
import { NetworkSwitch } from "./ui";

const PEOPLE = [
  { id: "tari", name: "Tari", work: "development", gross: parseUsdc("600"), share: 50 },
  { id: "maya", name: "Maya", work: "design", gross: parseUsdc("360"), share: 30 },
  { id: "leo", name: "Leo", work: "copywriting", gross: parseUsdc("240"), share: 20 },
];
const NAME: Record<Network, string> = { base: "Base", solana: "Solana" };

/** The whole idea in one object: one payment, cut three ways, and each piece can go somewhere else. */
export function Distribution() {
  const [choices, setChoices] = useState<Record<string, Network>>({ tari: "solana", maya: "base", leo: "base" });
  // Only a piece that has been changed moves, and only once each time.
  const [touched, setTouched] = useState<Record<string, number>>({});
  const gross = sum(PEOPLE.map((p) => p.gross));
  const feeOf = (id: string) => (choices[id] === "solana" ? EXAMPLE_SOLANA_TRANSFER_MICRO : 0n);
  const fees = sum(PEOPLE.map((p) => feeOf(p.id)));
  return (
    <section aria-label="Payment preview" className="flow">
      <div className="flow-source">
        <div className="mx-auto flex max-w-[84rem] flex-wrap items-baseline justify-between gap-x-6 px-4 py-3.5 sm:px-8">
          <p className="font-[560]">Your client pays once, on Base</p>
          <p className="money text-[1.5rem] leading-none font-[720] tracking-[-0.045em] sm:text-[2rem]">{formatUsdc(gross)} USDC</p>
        </div>
      </div>
      <ul className="flow-lanes">
        {PEOPLE.map((person, i) => {
          const network = choices[person.id]!;
          const fee = feeOf(person.id);
          return (
            <li key={person.id} className="lane" data-network={network} data-at={["first", "middle", "last"][i]} style={{ "--share": person.share } as CSSProperties}>
              <span key={`${network}-${touched[person.id] ?? 0}`} aria-hidden="true" className="pour" data-move={touched[person.id] ? true : undefined} />
              <div className="lane-switch">
                <NetworkSwitch
                  name={`preview-${person.id}`} label={`Where ${person.name} gets paid`} value={network}
                  onChange={(next) => {
                    setChoices((now) => ({ ...now, [person.id]: next }));
                    setTouched((now) => ({ ...now, [person.id]: (now[person.id] ?? 0) + 1 }));
                  }}
                />
              </div>
              <div className="lane-amount">
                <p className="leading-tight font-[620]">{person.name}<span className="font-[380] max-[24rem]:hidden">, {person.work}</span></p>
                <p className="money text-[clamp(1.9rem,8.6vw,2.6rem)] leading-none font-[720] tracking-[-0.055em] min-[72rem]:mt-1 min-[72rem]:text-[clamp(2.6rem,4.2vw,4.25rem)]"><span className="sr-only">Receives </span>{formatUsdc(person.gross - fee)}</p>
                <p className="mt-1 text-[0.875rem] leading-tight sm:text-[0.9375rem]">on {NAME[network]}, {fee === 0n ? "no delivery fee" : <>after {formatUsdc(fee)} delivery</>}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mx-auto flex max-w-[84rem] flex-wrap items-baseline justify-between gap-x-8 gap-y-1 px-4 pt-4 text-[0.9375rem] sm:px-8 lg:text-base">
        <p aria-live="polite">Team receives <strong className="money">{formatUsdc(gross - fees)} USDC</strong> after <span className="money">{formatUsdc(fees)}</span> in example delivery fees</p>
        <p className="text-moss">This is a preview. “Try a payday” starts fresh, before Maya has decided.</p>
      </div>
    </section>
  );
}
