"use client";

import { useState } from "react";
import { formatUnits } from "viem";
import { formatUsdc } from "@/domain/money";
import { api, messageOf, shorten, type Json } from "@/lib/api";
import { connectEvm, isRejection, sendCall, switchToBaseSepolia, useEvmWallets, type EvmWallet } from "@/lib/evm-wallet";
import type { LeadPayday, LeadRow } from "@/server/paydays";
import type { preparePayment, reviewPayday } from "@/server/payouts";
import { Ledger, NetworkMark, Notice, Usdc } from "../ui";

type Review = Json<Awaited<ReturnType<typeof reviewPayday>>>;
type Prepared = Json<Awaited<ReturnType<typeof preparePayment>>>;
type Approval = { needed: false } | { needed: true; amount: string; from: string; call: { to: string; data: string; value: string } };

const eth = (wei: string) => `${Number(formatUnits(BigInt(wei), 18)).toFixed(6)} ETH`;

export function PayPanel({ payday, refresh }: { payday: LeadPayday; refresh: (force?: boolean) => Promise<void> }) {
  const wallets = useEvmWallets();
  const [review, setReview] = useState<Review | null>(null);
  const [connected, setConnected] = useState<{ wallet: EvmWallet; address: string } | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [prepared, setPrepared] = useState<(Prepared & { name: string }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const ready = payday.people.filter((p) => p.status === "verified");
  const locked = payday.people.filter((p) => p.locked && p.status !== "received");
  const payable = locked.filter((p) => !p.attempt || ["prepared", "rejected", "released", "failed"].includes(p.attempt.state));
  const unsure = locked.filter((p) => p.attempt?.state === "signature_requested");

  async function run(key: string, work: () => Promise<string | void>) {
    setBusy(key);
    setProblem(null);
    setMessage(null);
    try {
      setMessage((await work()) ?? null);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  }

  const connect = (wallet: EvmWallet) =>
    run("connect", async () => {
      const address = await connectEvm(wallet);
      if (address.toLowerCase() !== payday.source.toLowerCase()) {
        throw new Error(`This payday pays from ${shorten(payday.source)}, but your wallet has ${shorten(address)} selected. Switch accounts and try again.`);
      }
      await switchToBaseSepolia(wallet);
      setConnected({ wallet, address });
      setApproval(await api<Approval>(`paydays/${payday.id}/approval`));
    });

  const approve = () =>
    run("approve", async () => {
      if (!connected || !approval?.needed) return;
      await switchToBaseSepolia(connected.wallet);
      try {
        await sendCall(connected.wallet, connected.address, approval.call);
      } catch (error) {
        if (isRejection(error)) return "You declined the permission. Nothing changed.";
        throw error;
      }
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1_500));
        const next = await api<Approval>(`paydays/${payday.id}/approval`);
        if (!next.needed) {
          setApproval(next);
          return "Permission given. You can now send the Solana payments.";
        }
      }
      throw new Error("Base hasn’t confirmed that permission yet. Wait a moment, then reconnect your wallet to check.");
    });

  const prepare = (row: LeadRow) =>
    run(row.id, async () => {
      setPrepared({ ...(await api<Prepared>(`paydays/${payday.id}/prepare`, { body: { allocationId: row.id } })), name: row.name });
    });

  const sign = () =>
    run("sign", async () => {
      if (!connected || !prepared) return;
      const { attemptId, call, name } = prepared;
      await switchToBaseSepolia(connected.wallet);
      // Recorded before the wallet opens. If this tab dies now, the payment can still be found.
      await api(`attempts/${attemptId}/opened`);
      setPrepared(null);
      let hash: string;
      try {
        hash = await sendCall(connected.wallet, connected.address, call);
      } catch (error) {
        const result = isRejection(error) ? await api<{ message: string }>(`attempts/${attemptId}/close`, { body: { reason: "rejected" } }) : null;
        await refresh(true).catch(() => undefined);
        if (result) return result.message;
        throw new Error("Your wallet didn’t say whether it sent this. We’re checking Base. Don’t pay again until this is clear.");
      }
      // The money has left by now. If we can’t be told, say so plainly. The payment is found on Base either way.
      const told = await api(`attempts/${attemptId}/submitted`, { body: { txHash: hash } }).then(() => true, () => false);
      await refresh(true).catch(() => undefined);
      if (!told) throw new Error(`${name}’s payment was sent, but we lost contact before recording it. Don’t pay again. Refresh this page and we’ll find it on Base.`);
      return `${name}’s payment was sent. You’ll see it here once it arrives.`;
    });

  const giveUp = (row: LeadRow) =>
    run(row.id, async () => {
      const result = await api<{ message: string }>(`attempts/${row.attempt!.id}/close`, { body: { reason: "abandoned" } });
      await refresh(true);
      return result.message;
    });

  if (payday.people.every((p) => p.status === "received")) {
    return (
      <section aria-labelledby="pay" className="panel">
        <h2 id="pay" className="text-2xl">Everyone has been paid</h2>
        <p className="mt-2">Every payment was checked on its network.</p>
      </section>
    );
  }

  const moving = locked.length - payable.length - unsure.length;
  return (
    <section aria-labelledby="pay" className="panel">
      <h2 id="pay" className="text-2xl">Pay</h2>

      {moving > 0 && payable.length === 0 && unsure.length === 0 && ready.length === 0 && (
        <p className="mt-2">
          {moving === 1 ? "One payment is on its way." : `${moving} payments are on their way.`} You don’t need to do anything. You can close this page and come
          back, and nothing will be sent twice.
        </p>
      )}

      {ready.length === 0 && locked.length === 0 && (
        <p className="mt-2 text-moss">Nobody is ready to be paid yet. People appear here once they’ve chosen a network, confirmed their wallet and agreed to the amount.</p>
      )}

      {ready.length > 0 && !review && (
        <div className="mt-3">
          <p>{ready.length === 1 ? `${ready[0]!.name} is ready.` : `${ready.map((p) => p.name).join(", ")} are ready.`} You can pay people who are ready now and the rest later.</p>
          <button type="button" className="btn btn-primary mt-4" disabled={busy !== null} onClick={() => void run("review", async () => { setReview(await api<Review>(`paydays/${payday.id}/review`)); await refresh(); })}>
            {busy === "review" ? "Getting prices" : "Review payments"}
          </button>
        </div>
      )}

      {review && <ReviewList review={review} busy={busy !== null} onCancel={() => setReview(null)} onConfirm={() => void run("lock", async () => {
        const items = review.items.flatMap((i) => (i.ready ? [{ allocationId: i.allocationId, revision: i.revision, quoteId: i.quoteId }] : []));
        await api(`paydays/${payday.id}/lock`, { body: { items } });
        setReview(null);
        setConnected(null);
        await refresh();
        return "Confirmed. These details can’t change while you pay.";
      })} />}

      {!review && payable.length > 0 && (
        <div className="mt-5">
          {!connected ? (
            <>
              <p>Connect {shorten(payday.source)} to sign.</p>
              <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
                {wallets.map((w) => <button key={w.id} type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void connect(w)}>Connect {w.name}</button>)}
              </div>
              {wallets.length === 0 && <p className="mt-2 text-moss">No wallet was found in this browser. Open this page in your wallet’s browser, or on a computer with the wallet installed.</p>}
            </>
          ) : approval?.needed ? (
            <div>
              <p>Circle’s transfer contract needs permission to take exactly <Usdc micro={BigInt(approval.amount)} /> from your wallet for the Solana payments, and no more.</p>
              <button type="button" className="btn btn-primary mt-3" disabled={busy !== null} onClick={() => void approve()}>{busy === "approve" ? "Waiting for Base" : "Allow this amount"}</button>
            </div>
          ) : null}

          {connected && !prepared && (
            <ul className="mt-5 rows">
              {payable.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span><span className="font-semibold">{row.name}</span> <Usdc micro={BigInt(row.gross)} /></span>
                  <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null || (row.chain === "solana" && approval?.needed)} onClick={() => void prepare(row)}>
                    {busy === row.id ? "Preparing" : row.attempt?.state === "failed" || row.attempt?.state === "rejected" ? `Try ${row.name} again` : `Pay ${row.name}`}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {prepared && (
            <div className="mt-5">
              <h3 className="text-xl">Check before you sign</h3>
              <div className="mt-2">
                <Ledger
                  rows={[
                    { label: "To", value: prepared.name },
                    { label: "Network", value: <NetworkMark network={prepared.chain} /> },
                    { label: "Leaves your wallet", value: <Usdc micro={BigInt(prepared.gross)} /> },
                    ...(prepared.chain === "solana" ? [{ label: "Delivery fee, at most", value: <Usdc micro={BigInt(prepared.maxFee)} />, note: "Taken from this person’s share, as they agreed." }] : []),
                    { label: `${prepared.name} gets at least`, value: <Usdc micro={BigInt(prepared.minNet)} />, strong: true },
                  ]}
                />
              </div>
              <p className="figures mt-3 text-[0.9375rem] break-all">Goes to {prepared.destination}</p>
              <p className="mt-2 text-[0.9375rem] text-moss">
                {prepared.chain === "solana"
                  ? "Your wallet will show a call to Circle’s contract. It burns this USDC on Base, and Circle issues the same amount, less the fee, on Solana. It can’t be undone."
                  : "Your wallet will show a normal USDC transfer on Base. It can’t be undone."}
              </p>
              <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
                <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void sign()}>{busy === "sign" ? "Check your wallet" : "Open wallet to sign"}</button>
                <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => setPrepared(null)}>Not now</button>
              </div>
            </div>
          )}
          {!prepared && (
            <p className="mt-3 text-[0.9375rem]">
              Need to change something?{" "}
              <button type="button" className="link min-h-11" disabled={busy !== null} onClick={() => void run("unlock", async () => {
                for (const row of payable) await api(`paydays/${payday.id}/unlock`, { body: { allocationId: row.id } });
                setApproval(null);
                await refresh();
                return "Unsent payments are open for changes again.";
              })}>Reopen unsent payments</button>
            </p>
          )}
        </div>
      )}

      {unsure.map((row) => (
        <div key={row.id} className="mt-5">
          <Notice>
            <p className="font-semibold">{row.name}’s payment isn’t clear yet</p>
            <p className="mt-1">Your wallet was opened, but we haven’t seen the payment on Base. Check your wallet’s recent activity.</p>
            <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
              <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={() => void run(row.id, async () => refresh(true))}>Check Base again</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null} onClick={() => void giveUp(row)}>I didn’t send it</button>
            </div>
          </Notice>
        </div>
      ))}

      <div aria-live="polite" className="mt-4 grid gap-3">
        {message && <Notice tone="good">{message}</Notice>}
        {problem && <Notice tone="problem">{problem}</Notice>}
      </div>
    </section>
  );
}

function ReviewList({ review, busy, onConfirm, onCancel }: { review: Review; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const ready = review.items.filter((i) => i.ready);
  const blocked = review.problems.some((p) => !p.startsWith("Two people"));
  const expires = ready.map((i) => i.expiresAt).sort()[0];
  return (
    <div className="mt-3 grid gap-6">
      <p>Check every line. You’ll confirm these details first, then sign each payment.</p>
      {review.items.map((item) =>
        item.ready ? (
          <div key={item.allocationId} className="rounded-md bg-mist p-4 text-[0.9375rem]">
            <div className="flex items-baseline justify-between gap-4 pb-2">
              <h3 className="text-lg">{item.name}</h3>
              <NetworkMark network={item.chain} />
            </div>
            <Ledger
              rows={[
                { label: "Leaves your wallet", value: <Usdc micro={BigInt(item.gross)} /> },
                { label: "Delivery fee, paid by them", value: <Usdc micro={BigInt(item.maxFee)} />, note: item.createsAccount ? "Includes opening their USDC account on Solana." : undefined },
                { label: "They get at least", value: <Usdc micro={BigInt(item.minNet)} />, strong: true },
              ]}
            />
            <p className="figures mt-2 text-[0.9375rem] break-all">Confirmed wallet: {item.destination}</p>
          </div>
        ) : (
          <Notice key={item.allocationId} tone="problem"><strong className="font-semibold">{item.name} can’t be paid yet.</strong> {item.reason}</Notice>
        ),
      )}
      <Ledger
        label="Total"
        rows={[
          { label: "Total", value: <Usdc micro={BigInt(review.total)} />, strong: true },
          { label: "In your wallet", value: <Usdc micro={BigInt(review.source.usdc)} /> },
          { label: "Base network gas, paid by you", value: <span className="figures">up to {eth(review.gasBudget)}</span>, note: `Your wallet has ${eth(review.source.eth)}.` },
          { label: "Wallet signatures", value: <span className="figures">{review.signatures}</span>, note: review.needsApproval ? "One to allow the Solana amount, then one for each person." : "One for each person." },
        ]}
      />
      {review.problems.map((p) => <Notice key={p} tone="problem">{p}</Notice>)}
      <p className="text-[0.9375rem] text-moss">
        Payments are separate, so some can arrive before others. {expires && `Prices hold until ${new Date(expires).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`}
      </p>
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <button type="button" className="btn btn-primary" disabled={busy || ready.length === 0 || blocked} onClick={onConfirm}>
          Confirm {ready.length === 1 ? "this payment" : `these ${ready.length} payments`} for {formatUsdc(BigInt(review.total))} USDC
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Go back</button>
      </div>
    </div>
  );
}
