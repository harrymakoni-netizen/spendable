"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { NETWORKS } from "@/config/networks";
import { centsToMicro, formatCents, formatUsdc } from "@/domain/money";
import { quoteCard } from "@/domain/quote";
import { recipientText, stageOf } from "@/domain/progress";
import { api, messageOf, type Json } from "@/lib/api";
import { connectEvm, isRejection, signEvm, switchToBaseSepolia, useEvmWallets } from "@/lib/evm-wallet";
import { connectSolana, useSolanaWallets } from "@/lib/solana-wallet";
import type { Claim, compareCosts } from "@/server/claims";
import { Ledger, NetworkMark, Notice, Usdc } from "../ui";
import { EnvironmentNote } from "./bits";
import { ReceiptTimeline } from "./receipt-timeline";

type Costs = Json<Awaited<ReturnType<typeof compareCosts>>>;

export function ClaimView({ initial, origin, cards }: { initial: Claim; origin: string; cards: boolean }) {
  const [claim, setClaim] = useState(initial);
  const [costs, setCosts] = useState<Costs | null>(null);
  const [priced, setPriced] = useState(0);
  const [changing, setChanging] = useState(initial.chain === null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = initial.id;

  const load = useCallback(async () => setClaim(await api<Claim>(`claims/${id}`, { method: "GET" })), [id]);
  const open = !claim.locked && claim.receivedNet === null;

  // Costs depend on the wallet too: a wallet that already holds USDC skips the account fee.
  // They’re read again whenever an agreement falls through, or the old price would be refused for ever.
  const asked = claim.attention !== null;
  useEffect(() => {
    if (!open) return;
    let live = true;
    api<Costs>(`claims/${id}/costs`).then((c) => live && setCosts(c), (e: unknown) => live && setProblem(messageOf(e)));
    return () => { live = false; };
  }, [id, open, claim.chain, claim.walletVerified, claim.gross, asked, priced]);

  useEffect(() => {
    if (claim.receivedNet !== null) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !busy) void load().catch(() => undefined);
    }, claim.locked ? 5_000 : 20_000);
    return () => clearInterval(timer);
  }, [load, claim.locked, claim.receivedNet, busy]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await load();
    } catch (error) {
      setProblem(isRejection(error) ? "You closed the wallet request. Nothing changed." : messageOf(error));
      setPriced((n) => n + 1);
      await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  const received = claim.receivedNet !== null;
  const stage = stageOf({ received, agreed: claim.agreed !== null, locked: claim.locked, attempt: claim.attempt?.state ?? null, attention: claim.attention !== null });
  const said = recipientText(stage, claim.chain);
  return (
    <div className="pt-5">
      <EnvironmentNote environment={claim.environment} />
      <div className={`mt-4 rounded-lg px-5 py-6 sm:px-7 ${received ? "bg-lime" : "bg-white"}`}>
      <h1 className="text-[1.375rem] leading-tight! tracking-[-0.025em]!">{received ? "You’ve received" : "You’ve been allocated"}</h1>
      <p className="mt-1"><Usdc micro={BigInt(claim.receivedNet ?? claim.gross)} unit={false} className="text-[clamp(2.75rem,14vw,4.75rem)] leading-[1.05] font-[720] tracking-[-0.055em]" /></p>
      <p className="mt-1">
        USDC for {claim.title}. {!received && <strong className="font-semibold">{claim.locked ? `${said.title}.` : "Awaiting sender approval."}</strong>}
      </p>
      </div>
      {claim.attention && open && <div className="mt-5"><Notice tone="problem">{claim.attention}</Notice></div>}
      <div aria-live="polite">{problem && <div className="mt-5"><Notice tone="problem">{problem}</Notice></div>}</div>

      {open && (
        <ol className="mt-4 grid gap-4">
          <li className="panel">
            <h2 className="text-xl">1. Choose a network</h2>
            {!changing && claim.chain ? (
              <p className="mt-2 flex flex-wrap items-center gap-x-5">
                <NetworkMark network={claim.chain} />
                <button type="button" className="link min-h-11" onClick={() => setChanging(true)}>Change</button>
              </p>
            ) : (
              <NetworkForm cards={cards} costs={costs} current={claim.chain} busy={busy} onSave={(chain) => run(async () => { await api(`claims/${id}/choice`, { body: { chain } }); setChanging(false); })} />
            )}
          </li>
          {claim.chain && !changing && (
            <li className="panel">
              <h2 className="text-xl">2. Confirm your wallet</h2>
              {claim.walletVerified && claim.destination ? (
                <div className="mt-2">
                  <p>Confirmed as yours:</p>
                  <p className="figures break-all">{claim.destination}</p>
                  <details>
                    <summary className="link min-h-11 content-center">Use a different wallet</summary>
                    <WalletStep key={claim.destination} chain={claim.chain} id={id} origin={origin} busy={busy} run={run} />
                  </details>
                </div>
              ) : (
                <WalletStep chain={claim.chain} id={id} origin={origin} busy={busy} run={run} />
              )}
            </li>
          )}
          {claim.walletVerified && !changing && (
            <li className="panel">
              <h2 className="text-xl">3. Agree to the amount</h2>
              {claim.agreed ? (
                <div className="mt-3">
                  <Notice tone="good">
                    <p className="font-semibold">You’re all set</p>
                    <p>You agreed to receive at least {formatUsdc(BigInt(claim.agreed.minNet))} USDC on {claim.chain === "solana" ? "Solana" : "Base"}. Nothing has been sent yet. You can change your choice until the sender starts paying.</p>
                  </Notice>
                </div>
              ) : (
                <AgreeForm claim={claim} costs={costs} busy={busy} onAgree={(body) => run(async () => { await api(`claims/${id}/agree`, { body }); })} />
              )}
            </li>
          )}
        </ol>
      )}

      {!open && (
        <section className="panel mt-4" aria-label="Payment progress">
          <Ledger
            rows={[
              { label: "Network", value: <NetworkMark network={claim.chain} /> },
              { label: "Allocated", value: <Usdc micro={BigInt(claim.gross)} /> },
              ...(received
                ? [
                    { label: "Delivery fee", value: <Usdc micro={BigInt(claim.gross) - BigInt(claim.receivedNet!)} /> },
                    { label: "Received", value: <Usdc micro={BigInt(claim.receivedNet!)} />, strong: true },
                  ]
                : claim.agreed ? [{ label: "You’ll get at least", value: <Usdc micro={BigInt(claim.agreed.minNet)} />, strong: true }] : []),
            ]}
          />
          <div role="status" className="mt-5">
            <h2 className="text-xl">{said.title}</h2>
            <p className="mt-1">{said.body}</p>
            {claim.attempt?.forwardState === "failed" && !received && <p className="mt-1">Circle approved it but couldn’t deliver it. The money is safe and can still be delivered.</p>}
          </div>
          <div className="mt-6"><ReceiptTimeline entries={claim.timeline} environment={claim.environment} label="Payment history" /></div>
          {received && claim.chain === "solana" && (
            <div className="mt-6 rounded-md bg-mist p-5">
              {cards ? (
                <>
                  <h2 className="text-2xl">Put some on a virtual card?</h2>
                  <p className="mt-2">It’s optional, and it’s a separate test in Vibed’s sandbox. It won’t use the test USDC you just received.</p>
                  <Link href="/card" className="btn btn-primary mt-4">Open the card page</Link>
                </>
              ) : (
                <>
                  <h2 className="text-xl">Virtual cards aren’t connected yet</h2>
                  <p className="mt-1">Your payment is complete without one. Nothing else is needed from you.</p>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <p className="mt-6 text-[0.9375rem] text-moss">
        The sender sees your network, wallet address and amount. They don’t see your card or what you plan to do. Payments on Base and Solana are public, so
        anyone can look up addresses and amounts there.
      </p>
    </div>
  );
}

function NetworkForm({ cards, costs, current, busy, onSave }: { cards: boolean; costs: Costs | null; current: "base" | "solana" | null; busy: boolean; onSave: (chain: "base" | "solana") => Promise<void> }) {
  const [choice, setChoice] = useState(current);
  const [asked, setAsked] = useState(false);
  const solana = costs?.solana;
  const card = costs?.cardPricing
    ? { issueCents: BigInt(costs.cardPricing.issueCents), loadFeeBps: BigInt(costs.cardPricing.loadFeeBps), loadFixedCents: BigInt(costs.cardPricing.loadFixedCents), minLoadCents: BigInt(costs.cardPricing.minLoadCents) }
    : null;
  const example = card && quoteCard(10_000n, true, card);
  const repeat = card && quoteCard(10_000n, false, card);
  const lines = {
    base: costs ? { net: formatUsdc(BigInt(costs.base.estimatedNet)), note: "No delivery fee" } : { net: null, note: "Getting the live price" },
    solana: !solana ? { net: null, note: "Getting the live price" } : solana.available ? { net: formatUsdc(BigInt(solana.estimatedNet)), note: `${formatUsdc(BigInt(solana.estimatedFee))} delivery fee` } : { net: null, note: solana.reason },
  };
  return (
    <form className="mt-3 grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!choice) return setAsked(true); void onSave(choice); }}>
      <fieldset aria-describedby={asked && !choice ? "network-problem" : undefined}>
        <legend className="sr-only">Network</legend>
        <div className="grid gap-2">
          {(["base", "solana"] as const).map((network) => (
            <label key={network} className="choice flex! items-center gap-3">
              <input type="radio" name="network" checked={choice === network} onChange={() => setChoice(network)} aria-label={NETWORKS[network].label} aria-describedby={`cost-${network}`} />
              <span className="text-[1.125rem] leading-tight font-[660]" aria-hidden="true">{NETWORKS[network].label}</span>
              <span id={`cost-${network}`} className="figures ml-auto grid min-w-0 text-right text-[0.875rem] leading-snug text-moss">
                <span className={lines[network].net ? "text-[1.125rem] font-[660] text-ink" : ""}>{lines[network].net ? <><span className="text-[0.875rem] font-[380] text-moss">about </span>{lines[network].net}</> : lines[network].note}</span>
                {lines[network].net && <span>{lines[network].note}</span>}
                <span>{network === "base" ? "No virtual card" : cards ? "Virtual card, optional" : "Virtual card not connected yet"}</span>
              </span>
            </label>
          ))}
        </div>
        {asked && !choice && <p id="network-problem" role="alert" className="mt-2 text-brick">Choose Base or Solana to continue.</p>}
      </fieldset>
      {cards && example && repeat && (
        <p className="text-[0.9375rem] text-moss">
          The card is optional and for online shopping only. Putting $100 on a new one costs ${formatCents(example.totalCents - 10_000n)} extra at Vibed’s current
          prices, or ${formatCents(repeat.totalCents - 10_000n)} if you already have one.
          {solana?.available && BigInt(solana.estimatedNet) > centsToMicro(example.totalCents) && ` That would leave about ${formatUsdc(BigInt(solana.estimatedNet) - centsToMicro(example.totalCents))} USDC in your wallet.`}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full sm:w-fit" disabled={busy}>Save my choice</button>
    </form>
  );
}

function WalletStep({ chain, id, origin, busy, run }: { chain: "base" | "solana"; id: string; origin: string; busy: boolean; run: (work: () => Promise<void>) => Promise<void> }) {
  const evm = useEvmWallets();
  const solana = useSolanaWallets();
  const back = `${origin}/claim/open?payment=${id}`;

  const prove = (connect: () => Promise<{ address: string; sign: (m: string) => Promise<string> }>) =>
    run(async () => {
      const { address, sign } = await connect();
      const { challengeId, message } = await api<{ challengeId: string; message: string }>(`claims/${id}/challenge`, { body: { address } });
      await api(`claims/${id}/proof`, { body: { challengeId, signature: await sign(message) } });
    });

  const options =
    chain === "solana"
      ? solana.map((w) => ({ key: w.name, name: w.name, go: () => prove(() => connectSolana(w)) }))
      : evm.map((w) => ({
          key: w.id,
          name: w.name,
          go: () => prove(async () => {
            const address = await connectEvm(w);
            await switchToBaseSepolia(w).catch(() => undefined); // Signing a message works on any network.
            return { address, sign: (m) => signEvm(w, address, m) };
          }),
        }));

  return (
    <div className="mt-2">
      <p>Sign a short message to show the wallet is yours. It’s free and doesn’t move money.</p>
      {options.length > 0 && (
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          {options.map((o) => <button key={o.key} type="button" className="btn btn-primary" disabled={busy} onClick={() => void o.go()}>{busy ? "Check your wallet" : `Use ${o.name}`}</button>)}
        </div>
      )}
      {options.length === 0 && (
        <div className="mt-4 grid gap-3 rounded-md bg-mist p-4">
          <p className="font-semibold">No {NETWORKS[chain].label} wallet was found in this browser</p>
          {chain === "solana" ? (
            <>
              <p>
                On a phone, open this page inside your wallet app:{" "}
                <a className="link" href={`https://phantom.app/ul/browse/${encodeURIComponent(back)}?ref=${encodeURIComponent(origin)}`} rel="noreferrer">open in Phantom</a>. You’ll sign in with your
                email again, and your choice is saved.
              </p>
              <p>
                New to Solana? Get <a className="link" href="https://phantom.com/download" target="_blank" rel="noreferrer noopener">Phantom</a> or{" "}
                <a className="link" href="https://solflare.com/download" target="_blank" rel="noreferrer noopener">Solflare</a>, create a wallet there, then come back to this page. Never share your
                recovery phrase. We’ll never ask for it.
              </p>
            </>
          ) : (
            <p>
              Open this page in your wallet app’s browser, or install a wallet such as{" "}
              <a className="link" href="https://metamask.io/download/" target="_blank" rel="noreferrer noopener">MetaMask</a> and come back. Your choice is saved. Never share your recovery phrase. We’ll
              never ask for it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AgreeForm({ claim, costs, busy, onAgree }: { claim: Claim; costs: Costs | null; busy: boolean; onAgree: (body: { revision: number; minNet: string; usageConsent: boolean; firstTimeSolana: boolean | null }) => Promise<void> }) {
  const [consent, setConsent] = useState(claim.usageConsent);
  const [first, setFirst] = useState<boolean | null>(null);
  const cost = claim.chain === "solana" ? costs?.solana : costs?.base;
  if (!cost) return <p className="mt-2 text-moss">Getting the live price.</p>;
  if (!cost.available) return <div className="mt-3"><Notice tone="problem">{cost.reason} Your choice is saved.</Notice></div>;
  return (
    <form className="mt-3 grid gap-5" onSubmit={(e) => { e.preventDefault(); void onAgree({ revision: claim.revision, minNet: cost.minNet, usageConsent: consent, firstTimeSolana: first }); }}>
      <Ledger
        rows={[
          { label: "Allocated to you", value: <Usdc micro={BigInt(claim.gross)} /> },
          { label: "Delivery fee now", value: <Usdc micro={BigInt(cost.estimatedFee)} />, note: claim.chain === "solana" ? `It can move a little, but never above ${formatUsdc(BigInt(cost.feeCap))} without asking you again.` : "The sender pays Base gas." },
          { label: "You’ll get at least", value: <Usdc micro={BigInt(cost.minNet)} />, strong: true },
        ]}
      />
      {claim.chain === "solana" && (
        <fieldset>
          <legend className="font-medium">Is this your first time using Solana? You can skip this.</legend>
          <div className="flex gap-6">
            {([[true, "Yes"], [false, "No"]] as const).map(([value, label]) => (
              <label key={label} className="flex min-h-11 items-center gap-2"><input type="radio" name="first" className="size-5 accent-ink" checked={first === value} onChange={() => setFirst(value)} />{label}</label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-5 shrink-0 accent-ink" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Optional: the sender may include this payment’s transaction links in a private test report. Your name, email and wallet are left out, but the links themselves are public.</span>
      </label>
      <button type="submit" className="btn btn-primary w-full sm:w-fit" disabled={busy}>Agree to receive at least {formatUsdc(BigInt(cost.minNet))} USDC</button>
    </form>
  );
}
