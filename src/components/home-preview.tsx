"use client";

import { useState } from "react";
import { parseUsdc, sum } from "@/domain/money";
import { EXAMPLE_SOLANA_TRANSFER_MICRO, type Network } from "@/domain/quote";
import { PayStrip } from "./pay-strip";
import { Ledger, Usdc } from "./ui";

const PEOPLE = [
  { id: "tari", name: "Tari", gross: parseUsdc("600") },
  { id: "maya", name: "Maya", gross: parseUsdc("360") },
  { id: "leo", name: "Leo", gross: parseUsdc("240") },
];

/** Try the idea before reading about it. Figures are the example’s fixed ones. */
export function HomePreview() {
  const [choices, setChoices] = useState<Record<string, Network>>({ tari: "solana", maya: "base", leo: "base" });
  const gross = sum(PEOPLE.map((p) => p.gross));
  const onSolana = PEOPLE.filter((p) => choices[p.id] === "solana").length;
  const fees = EXAMPLE_SOLANA_TRANSFER_MICRO * BigInt(onSolana);

  return (
    <section aria-label="Payment preview" className="rounded-md border-[1.5px] border-rule bg-ivory p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-semibold">Website redesign</p>
        <p>
          <Usdc micro={gross} className="text-[1.35rem]" /> <span className="text-moss">on Base</span>
        </p>
      </div>
      <div className="mt-4">
        <PayStrip label="1,200 USDC split between three people" stubs={PEOPLE.map((p) => ({ ...p, network: choices[p.id]! }))} />
      </div>

      <div className="mt-6 grid gap-1">
        {PEOPLE.map((person) => (
          <fieldset key={person.id} className="flex items-center justify-between gap-3">
            <legend className="sr-only">Where {person.name} gets paid</legend>
            <span aria-hidden="true" className="font-medium">{person.name}</span>
            <span className="flex">
              {(["base", "solana"] as const).map((network) => (
                <label
                  key={network}
                  className="flex min-h-11 items-center gap-2 px-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ink"
                >
                  <input
                    type="radio"
                    name={`preview-${person.id}`}
                    className="size-5 accent-ink focus-visible:outline-none"
                    checked={choices[person.id] === network}
                    onChange={() => setChoices((now) => ({ ...now, [person.id]: network }))}
                  />
                  {network === "base" ? "Base" : "Solana"}
                </label>
              ))}
            </span>
          </fieldset>
        ))}
      </div>

      <div className="mt-4" aria-live="polite">
        <Ledger
          rows={[
            { label: "Delivery to Solana", value: <Usdc micro={fees} /> },
            { label: "Your team receives", value: <Usdc micro={gross - fees} />, strong: true },
          ]}
        />
      </div>
      <p className="mt-3 text-[0.9375rem] text-moss">
        Example figures: 1.00 USDC per Solana delivery, taken from that person’s share. You pay Base network gas separately.
      </p>
    </section>
  );
}
