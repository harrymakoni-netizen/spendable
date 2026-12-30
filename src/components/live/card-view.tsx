"use client";

import { useCallback, useEffect, useState } from "react";
import { centsToMicro, formatCents, formatUsdc, parseCents } from "@/domain/money";
import { quoteCard } from "@/domain/quote";
import { api, messageOf, type Json } from "@/lib/api";
import type { getCardPage } from "@/server/cards";
import { Ledger, Notice, Usd, Usdc } from "../ui";
import { VirtualCard } from "../virtual-card";

type Data = Json<Awaited<ReturnType<typeof getCardPage>>>;
type Order = Data["orders"][number];

const ORDER_TEXT: Record<Order["status"], string> = {
  creating: "Being created. If this doesn’t change, check it again. It won’t be ordered twice.",
  waiting: "Waiting for payment.",
  paid: "Payment seen. The card isn’t loaded yet.",
  processing: "Payment accepted. Vibed is loading the card.",
  completed: "Done. The card was loaded.",
  failed: "This didn’t go through and the card wasn’t loaded. In a live order, Vibed would have to look into the payment.",
  expired: "This order ran out of time. Nothing was loaded.",
  underpaid: "Vibed received less than the exact amount, so the card wasn’t loaded. In a live order, Vibed would have to sort this out.",
};
const OPEN = new Set(["creating", "waiting", "paid", "processing"]);

export function CardView({ initial }: { initial: Data }) {
  const [data, setData] = useState(initial);
  const [amount, setAmount] = useState("100");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => setData(await api<Data>("card", { method: "GET" })), []);
  const { card, pricing } = data;
  const open = data.orders.find((o) => OPEN.has(o.status));

  const settling = open && (open.status === "paid" || open.status === "processing") ? open.id : null;
  useEffect(() => {
    if (!settling) return;
    const timer = setInterval(() => void api(`card/orders/${settling}/refresh`).then(load).catch(() => undefined), 5_000);
    return () => clearInterval(timer);
  }, [settling, load]);

  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setProblem(null);
    setMessage(null);
    try {
      setMessage((await work()) ?? null);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      await load().catch(() => undefined);
      setBusy(false);
    }
  }

  let quote: ReturnType<typeof quoteCard> | null = null;
  let amountProblem: string | null = null;
  if (pricing) {
    const price = { issueCents: BigInt(pricing.issueCents), loadFeeBps: BigInt(pricing.loadFeeBps), loadFixedCents: BigInt(pricing.loadFixedCents), minLoadCents: BigInt(pricing.minLoadCents) };
    try {
      const cents = parseCents(amount);
      if (cents < price.minLoadCents) amountProblem = `The smallest load is $${formatCents(price.minLoadCents)}.`;
      else quote = quoteCard(cents, !card, price);
    } catch (error) {
      amountProblem = messageOf(error);
    }
  }

  return (
    <div className="pt-6">
      <Notice>
        <strong className="font-semibold">{data.environment === "local_stack" ? "Local stand-in for the Vibed sandbox." : "Vibed sandbox."}</strong> Nothing here uses the USDC you received, on any network. Card payments are simulated{data.environment === "local_stack" ? " on this computer" : " by Vibed"}.
      </Notice>
      <h1 className="mt-6 text-[clamp(1.8rem,5vw,2.8rem)]">{card ? "Your virtual card" : "Get a virtual card"}</h1>
      <div aria-live="polite" className="mt-4 grid gap-3">
        {message && <Notice tone="good">{message}</Notice>}
        {problem && <Notice tone="problem">{problem}</Notice>}
        {!data.configured && <Notice tone="problem">The Vibed sandbox key isn’t set up on this server, so cards can’t be ordered yet.</Notice>}
      </div>

      <div className="mt-6 grid gap-x-14 gap-y-10 lg:grid-cols-2">
        <section aria-label={card ? "Card" : "About the card"}>
          {card ? (
            <>
              <VirtualCard balance={card.balanceCents === null ? null : BigInt(card.balanceCents)} last4={card.last4} frozen={card.frozen} label="Online virtual card" />
              {card.activationPending && (
                <div className="mt-4"><Notice>
                  <p>Vibed is still activating this card.</p>
                  <button type="button" className="btn btn-secondary btn-small mt-2" disabled={busy} onClick={() => void run(async () => { await api(`card/${card.id}/activate`); })}>Activate in the sandbox</button>
                </Notice></div>
              )}
              <div className="mt-5 grid gap-2 sm:flex sm:flex-wrap">
                <button type="button" className="btn btn-secondary" disabled={busy} aria-pressed={card.frozen} onClick={() => void run(async () => { await api(`card/${card.id}/freeze`, { body: { frozen: !card.frozen } }); return card.frozen ? "Card unfrozen." : "Card frozen."; })}>
                  {card.frozen ? "Unfreeze card" : "Freeze card"}
                </button>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => { await api(`card/${card.id}/purchase`, { body: { outcome: "approved" } }); })}>Test a $12.50 purchase</button>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => { await api(`card/${card.id}/refresh`); return "Balance checked."; })}>Check balance</button>
              </div>
              <h2 className="mt-8 text-xl">Purchases</h2>
              {data.transactions === null ? (
                <p className="mt-2">Vibed’s card activity isn’t available right now. Check the balance again in a minute.</p>
              ) : data.transactions.length === 0 ? (
                <p className="mt-2 text-moss">No purchases yet.</p>
              ) : (
                <ul className="mt-2 border-t-[1.5px] border-ink">
                  {data.transactions.map((t) => (
                    <li key={t.id} className="flex justify-between gap-4 border-b border-rule py-2.5">
                      <span>{t.description}{t.status === "declined" && <span className="block text-[0.9375rem] text-brick">Declined{t.declineReason ? `: ${t.declineReason}` : ""}</span>}</span>
                      <Usd cents={BigInt(t.amountCents)} className={t.status === "declined" ? "line-through" : ""} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="grid gap-3">
              <p>For online shopping only. Some shops may not accept it.</p>
              <p>You can reuse the same card on your next payday and skip the new card price.</p>
              {data.receivedUsdc && <p>Your last Solana payment was <Usdc micro={BigInt(data.receivedUsdc)} />. We use it as the limit for test loads.</p>}
            </div>
          )}
        </section>

        <section aria-labelledby="add">
          <h2 id="add" className="text-2xl">{card ? "Add money" : "Order and load"}</h2>
          {open ? (
            <div className="mt-3">
              <Ledger
                rows={[
                  { label: "Goes on the card", value: <Usd cents={BigInt(open.creditCents)} /> },
                  { label: open.payAmountMicro ? "Exact amount to pay" : "Estimated total", value: <Usdc micro={open.payAmountMicro ? BigInt(open.payAmountMicro) : centsToMicro(BigInt(open.estimatedTotalCents))} />, strong: true },
                  ...(open.expiresAt ? [{ label: "Expires", value: new Date(open.expiresAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) }] : []),
                ]}
              />
              <p className="mt-3" role="status">{ORDER_TEXT[open.status]}</p>
              {open.lastError && <p className="mt-1 text-[0.9375rem] text-moss">Last check: {open.lastError}</p>}
              <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
                {open.status === "waiting" && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(async () => { await api(`card/orders/${open.id}/pay`); })}>Simulate paying this order</button>}
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => { await api(`card/orders/${open.id}/refresh`); })}>Check status</button>
              </div>
            </div>
          ) : (
            <form className="mt-3 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (quote) void run(async () => { await api("card", { body: { amount } }); }); }}>
              <div>
                <label htmlFor="load" className="font-medium">Amount for the card, in dollars</label>
                <input id="load" className="field figures mt-1 max-w-48 block" inputMode="decimal" autoComplete="off" value={amount} aria-invalid={amountProblem ? true : undefined} aria-describedby="load-problem" onChange={(e) => setAmount(e.target.value)} />
                <p id="load-problem" role="status" className="mt-1 min-h-6 text-brick">{amountProblem}</p>
              </div>
              {!pricing && <Notice tone="problem">Vibed’s prices aren’t available right now, so we can’t show a total. Try again in a minute.</Notice>}
              {quote && (
                <Ledger
                  label="Estimated cost"
                  rows={[
                    { label: "Goes on the card", value: <Usd cents={quote.creditCents} /> },
                    ...(card ? [] : [{ label: "New card", value: <Usd cents={quote.issueCents} /> }]),
                    { label: "Load fee", value: <Usd cents={quote.loadFeeCents} /> },
                    { label: "Estimated total", value: <Usd cents={quote.totalCents} />, strong: true, note: "Vibed confirms the exact amount next." },
                  ]}
                />
              )}
              <button type="submit" className="btn btn-primary w-full sm:w-fit" disabled={busy || !quote || !data.configured}>{busy ? "One moment" : "Get the exact price"}</button>
            </form>
          )}

          {data.orders.some((o) => !OPEN.has(o.status)) && (
            <>
              <h2 className="mt-9 text-xl">Past loads</h2>
              <ul className="mt-2 border-t-[1.5px] border-ink">
                {data.orders.filter((o) => !OPEN.has(o.status)).map((o) => (
                  <li key={o.id} className="border-b border-rule py-3">
                    <p className="flex justify-between gap-4"><span>{o.purpose === "card" ? "New card" : "Added to card"}</span><Usd cents={BigInt(o.creditCents)} /></p>
                    <p className="text-[0.9375rem] text-moss">
                      {ORDER_TEXT[o.status]}
                      {o.status === "completed" && o.priceCents && ` Total $${formatCents(BigInt(o.priceCents))}.`}
                      {o.status === "underpaid" && o.receivedMicro && ` Received ${formatUsdc(BigInt(o.receivedMicro))} USDC.`}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
