"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatUsdc, microToDecimal } from "@/domain/money";
import { progressText, STATUS_LABEL } from "@/domain/status";
import { api, messageOf, shorten } from "@/lib/api";
import type { LeadPayday, LeadRow } from "@/server/paydays";
import { PayBar } from "../pay-bar";
import { NetworkMark, Notice, Usdc } from "../ui";
import { EnvironmentNote } from "./bits";
import { PayPanel } from "./pay-panel";
import { ReceiptTimeline } from "./receipt-timeline";

const MOVING = new Set(["signature_requested", "submitted", "source_confirmed", "attested", "delivering"]);

export function PaydayView({ initial }: { initial: LeadPayday }) {
  const router = useRouter();
  const [payday, setPayday] = useState(initial);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const check = useCallback(
    async (force = false) => setPayday(await api<LeadPayday>(`paydays/${initial.id}/check`, { body: { force } })),
    [initial.id],
  );

  // Keeps going while something is moving, and otherwise looks now and then for new choices.
  const moving = payday.people.some((p) => p.attempt && MOVING.has(p.attempt.state));
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void check().catch(() => undefined);
    }, moving ? 4_000 : 15_000);
    return () => clearInterval(timer);
  }, [check, moving]);

  async function run(key: string, work: () => Promise<string | void>) {
    setBusy(key);
    setProblem(null);
    setMessage(null);
    try {
      const said = await work();
      await check();
      if (said) setMessage(said);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  }

  const invite = (row: LeadRow) =>
    run(row.id, async () => {
      const { url } = await api<{ url: string }>(`paydays/${payday.id}/invite`, { body: { allocationId: row.id } });
      setLinks((now) => ({ ...now, [row.id]: url }));
      return `${row.name}’s link is ready. Copy it now, because it’s only shown once.`;
    });

  return (
    <div className="pt-6">
      <EnvironmentNote environment={payday.environment} />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h1 className="text-[clamp(1.9rem,5vw,3rem)]">{payday.title}</h1>
        <p><Usdc micro={BigInt(payday.total)} className="text-3xl font-[700] tracking-[-0.045em]" /> <span className="inline-block text-moss">from {shorten(payday.source)}</span></p>
      </div>
      <div className="mt-5">
        <PayBar
          label="How this payday is split"
          slices={payday.people.map((p) => ({ id: p.id, name: p.name, gross: BigInt(p.gross), network: p.chain, paid: p.status === "received" }))}
        />
      </div>

      <div aria-live="polite" className="mt-3 grid gap-3">
        {message && <Notice tone="good">{message}</Notice>}
        {problem && <Notice tone="problem">{problem}</Notice>}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
        <section aria-labelledby="people" className="panel">
          <h2 id="people" className="text-2xl">People</h2>
          <ul className="mt-3 rows">
            {payday.people.map((row) => (
              <li key={row.id} className="py-4" data-testid={`person-${row.name}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h3 className="text-lg tracking-[-0.02em]!">{row.name}</h3>
                  <Usdc micro={BigInt(row.gross)} className="text-lg font-[640]" />
                </div>
                <p className={`font-medium ${row.status === "needs_attention" ? "text-brick" : ""}`}>{STATUS_LABEL[row.status]}</p>
                {row.attention && <p className="text-[0.9375rem]">{row.attention}</p>}
                {row.chain && (
                  <p className="figures mt-1 flex flex-wrap gap-x-4 text-[0.9375rem]">
                    <NetworkMark network={row.chain} />
                    {row.destination && <span className="break-all text-moss">{row.destination}</span>}
                  </p>
                )}
                {row.attempt && row.status !== "received" && !["released", "prepared"].includes(row.attempt.state) && (
                  <p className="mt-1 text-[0.9375rem]">{progressText(row.attempt.state, row.chain ?? "base", row.attempt.forwardState)}</p>
                )}
                {row.attempt?.lastError && row.status !== "received" && <p className="mt-1 text-[0.9375rem] text-moss">Last check: {row.attempt.lastError}</p>}
                {row.received && <p className="figures mt-1 text-[0.9375rem]">Received {formatUsdc(BigInt(row.received.net))} USDC, checked on the network.</p>}
                {row.timeline.length > 0 && (
                  <details open={row.attempt !== null && row.status !== "received" ? true : undefined}>
                    <summary className="link min-h-11 content-center">{row.name}’s payment history</summary>
                    <div className="pt-1 pb-3"><ReceiptTimeline entries={row.timeline} environment={payday.environment} label={`${row.name}’s payment history`} /></div>
                  </details>
                )}

                {links[row.id] && <LinkBox url={links[row.id]!} name={row.name} />}
                {!row.locked && row.status !== "received" && (
                  <div className="mt-1 flex flex-wrap gap-x-5">
                    <button type="button" className="link min-h-11" disabled={busy !== null} onClick={() => void invite(row)}>
                      {row.status === "not_invited" ? `Make ${row.name}’s link` : "Replace link"}
                    </button>
                    {row.status !== "not_invited" && (
                      <CancelLink name={row.name} chosen={row.chain !== null} disabled={busy !== null} onCancel={() => run(row.id, async () => {
                        await api(`paydays/${payday.id}/revoke`, { body: { allocationId: row.id } });
                        setLinks((now) => Object.fromEntries(Object.entries(now).filter(([id]) => id !== row.id)));
                        return `${row.name}’s link no longer works, and their choice was cleared.`;
                      })} />
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <EditAmounts key={payday.people.map((p) => p.gross).join()} payday={payday} disabled={busy !== null} onSave={(amounts) => run("amounts", async () => {
            const { changed } = await api<{ changed: number }>(`paydays/${payday.id}/amounts`, { body: { amounts } });
            return changed ? "Amounts saved. Anyone whose amount changed has to agree again." : undefined;
          })} />
        </section>

        <div className="grid gap-5 lg:sticky lg:top-5">
          <PayPanel payday={payday} refresh={check} />
          <section aria-labelledby="keep" className="panel">
            <h2 id="keep" className="text-xl">Keep or remove</h2>
            <div className="mt-2 grid justify-items-start">
              <button type="button" className="link min-h-11" disabled={busy !== null} onClick={() => void run("template", async () => { await api(`paydays/${payday.id}/template`, { body: { name: payday.title } }); return "Saved the names and percentages for next time."; })}>
                Save this split for next time
              </button>
              <a className="link inline-flex min-h-11 items-center" href={`/api/paydays/${payday.id}/export`} download={`spendable-audit-${payday.id.slice(0, 8)}.json`}>Download the private audit file</a>
              <DeletePayday onDelete={() => run("delete", async () => {
                await api(`paydays/${payday.id}`, { method: "DELETE" });
                router.push("/paydays/new");
                await new Promise(() => undefined);
              })} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function CancelLink({ name, chosen, disabled, onCancel }: { name: string; chosen: boolean; disabled: boolean; onCancel: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="link min-h-11" disabled={disabled} onClick={() => setAsking(true)}>Cancel link</button>;
  return (
    <div className="mt-1 grid w-full gap-3 rounded-md bg-mist p-4">
      <p className="text-[0.9375rem]">{name}’s link will stop working{chosen ? ", and they’ll have to choose and confirm their wallet again" : ""}.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-small" disabled={disabled} onClick={() => { setAsking(false); void onCancel(); }}>Cancel {name}’s link</button>
        <button type="button" className="btn btn-small bg-white hover:bg-rule" onClick={() => setAsking(false)}>Keep it</button>
      </div>
    </div>
  );
}

function LinkBox({ url, name }: { url: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <div className="mt-3 grid gap-2">
      <label className="grid gap-1">
        <span className="text-[0.9375rem]">Private link for {name}. Anyone with it still needs {name}’s email to open the payment.</span>
        <input className="field figures text-[0.9375rem]" readOnly value={url} onFocus={(e) => e.target.select()} />
      </label>
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <button type="button" className="btn btn-primary btn-small" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>{copied ? "Copied" : "Copy link"}</button>
        {canShare && <button type="button" className="btn btn-secondary btn-small" onClick={() => void navigator.share({ title: "Your payment", text: "Choose where to receive your payment.", url }).catch(() => undefined)}>Share</button>}
      </div>
    </div>
  );
}

function EditAmounts({ payday, disabled, onSave }: { payday: LeadPayday; disabled: boolean; onSave: (amounts: Record<string, string>) => Promise<void> }) {
  const open = payday.people.filter((p) => !p.locked && p.status !== "received");
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(open.map((p) => [p.id, microToDecimal(BigInt(p.gross)).replace(/\.?0+$/, "")])));
  if (open.length < 2) return null;
  return (
    <details className="mt-3 rounded-md bg-mist px-4">
      <summary className="min-h-12 content-center font-semibold">Change amounts</summary>
      <form className="grid gap-3 pb-5" onSubmit={(e) => { e.preventDefault(); void onSave(values); }}>
        <p className="text-[0.9375rem] text-moss">The total has to stay {formatUsdc(BigInt(payday.total))} USDC. Anyone whose amount changes has to agree again.</p>
        {open.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-4">
            <label htmlFor={`edit-${p.id}`}>{p.name}</label>
            <input id={`edit-${p.id}`} className="field figures max-w-40 text-right" inputMode="decimal" value={values[p.id] ?? ""} onChange={(e) => setValues({ ...values, [p.id]: e.target.value })} />
          </div>
        ))}
        <button type="submit" className="btn btn-secondary btn-small w-fit" disabled={disabled}>Save amounts</button>
      </form>
    </details>
  );
}

function DeletePayday({ onDelete }: { onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="link min-h-11 text-brick" onClick={() => setAsking(true)}>Delete this payday</button>;
  return (
    <div className="mt-2 grid gap-3">
      <p>This removes the payday, its links and everyone’s choices from Spendable. Transactions already on a public network stay there.</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary btn-small border-brick! text-brick!" onClick={() => void onDelete()}>Delete payday</button>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => setAsking(false)}>Keep it</button>
      </div>
    </div>
  );
}
