"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatUsdc, parsePositiveUsdc, sum } from "@/domain/money";
import { checkFixedSplit, findDuplicateEmails, formatBps, MAX_RECIPIENTS, parsePercent, splitByBps } from "@/domain/split";
import { api, messageOf } from "@/lib/api";
import { connectEvm, useEvmWallets } from "@/lib/evm-wallet";
import { PayBar } from "../pay-bar";
import { Notice, Usdc } from "../ui";

type Row = { key: number; name: string; email: string; value: string };
export type Template = { id: string; name: string; shares: { name: string; bps: number }[] };

const blank = (key: number): Row => ({ key, name: "", email: "", value: "" });

export function NewPayday({ templates }: { templates: Template[] }) {
  const router = useRouter();
  const wallets = useEvmWallets();
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState("");
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<"percent" | "fixed">("percent");
  const [rows, setRows] = useState<Row[]>([blank(1), blank(2)]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const plan = preview(total, mode, rows);
  const change = (key: number, patch: Partial<Row>) => {
    setConfirmed(false);
    setRows((now) => now.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  async function submit() {
    setProblem(null);
    if (plan.state !== "ready") return setProblem(plan.message);
    if (plan.hasRounding && !confirmed) return setProblem("Check the rounded amounts and tick the box to confirm them.");
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("paydays", {
        body: {
          title, sourceAddress: source, total, mode, confirmRounding: confirmed,
          people: rows.map((r) => ({ name: r.name, email: r.email.trim(), ...(mode === "percent" ? { bps: parsePercent(r.value) } : { amount: r.value }) })),
        },
      });
      router.push(`/paydays/${id}`);
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  }

  return (
    <form className="panel grid gap-9" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {templates.length > 0 && (
        <div>
          <label htmlFor="template" className="font-medium">Start from a saved split</label>
          <select
            id="template"
            className="field mt-1 max-w-md"
            defaultValue=""
            onChange={(event) => {
              const template = templates.find((t) => t.id === event.target.value);
              if (!template) return;
              setMode("percent");
              setConfirmed(false);
              setRows(template.shares.map((s, i) => ({ key: Date.now() + i, name: s.name, email: "", value: formatBps(s.bps) })));
            }}
          >
            <option value="">Choose a split</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <p className="mt-1 text-[0.9375rem] text-moss">Names and percentages only. Everyone gets a new link and chooses again.</p>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="title" className="font-medium">What is this for?</label>
          <input id="title" className="field mt-1" required maxLength={80} autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
          <p className="mt-1 text-[0.9375rem] text-moss">Your teammates see this.</p>
        </div>
        <div>
          <label htmlFor="total" className="font-medium">Total in USDC</label>
          <input id="total" className="field figures mt-1" required inputMode="decimal" autoComplete="off" value={total} onChange={(e) => { setTotal(e.target.value); setConfirmed(false); }} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="source" className="font-medium">Paying wallet on Base Sepolia</label>
          <input id="source" className="field figures mt-1" required spellCheck={false} autoComplete="off" value={source} onChange={(e) => setSource(e.target.value)} />
          <div className="mt-2 grid gap-2 sm:flex sm:flex-wrap">
            {wallets.map((wallet) => (
              <button key={wallet.id} type="button" className="btn btn-secondary btn-small" onClick={() => void connectEvm(wallet).then(setSource, (e: unknown) => setProblem(messageOf(e)))}>
                Use {wallet.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      <fieldset>
        <legend className="text-2xl font-[700] tracking-[-0.03em]">Who gets what</legend>
        <div className="mt-2 flex flex-wrap gap-x-6">
          {([["percent", "Split by percentage"], ["fixed", "Set exact amounts"]] as const).map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="mode" className="size-5 accent-ink" checked={mode === value} onChange={() => { setMode(value); setConfirmed(false); setRows((now) => now.map((r) => ({ ...r, value: "" }))); }} />
              {label}
            </label>
          ))}
        </div>
        <ol className="mt-3 rows">
          {rows.map((row, i) => (
            <li key={row.key} className="grid grid-cols-[1fr_7rem] gap-3 py-4 sm:grid-cols-[1fr_1.4fr_7rem_auto] sm:items-end">
              <div>
                <label htmlFor={`name-${row.key}`} className="font-medium">Name</label>
                <input id={`name-${row.key}`} className="field mt-1" required maxLength={60} autoComplete="off" value={row.name} onChange={(e) => change(row.key, { name: e.target.value })} />
              </div>
              <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                <label htmlFor={`email-${row.key}`} className="font-medium">Private email</label>
                <input id={`email-${row.key}`} className="field mt-1" type="email" required autoComplete="off" value={row.email} onChange={(e) => change(row.key, { email: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`value-${row.key}`} className="font-medium">{mode === "percent" ? "Share, %" : "USDC"}</label>
                <input id={`value-${row.key}`} className="field figures mt-1" required inputMode="decimal" autoComplete="off" value={row.value} onChange={(e) => change(row.key, { value: e.target.value })} />
              </div>
              {rows.length > 1 && (
                <button type="button" className="link order-4 min-h-11 justify-self-start sm:order-none" aria-label={`Remove person ${i + 1}`} onClick={() => setRows((now) => now.filter((r) => r.key !== row.key))}>Remove</button>
              )}
            </li>
          ))}
        </ol>
        {rows.length < MAX_RECIPIENTS && (
          <button type="button" className="btn btn-secondary btn-small mt-4" onClick={() => setRows((now) => [...now, blank(Date.now())])}>Add a person</button>
        )}
      </fieldset>

      <div aria-live="polite">
        {plan.state === "ready" ? (
          <>
            <PayBar label="How the total is split" slices={rows.map((r, i) => ({ id: String(r.key), name: r.name || `Person ${i + 1}`, gross: plan.amounts[i]!, network: null }))} />
            <ul aria-label="Each person’s amount" className={`mt-4 grid gap-1.5 ${plan.hasRounding ? "" : "sm:sr-only"}`}>
              {rows.map((r, i) => (
                <li key={r.key} className="flex items-baseline justify-between gap-4"><span className="min-w-0 truncate">{r.name || `Person ${i + 1}`}</span><Usdc micro={plan.amounts[i]!} className="font-[620]" /></li>
              ))}
            </ul>
            <p className="mt-3">Everything is allocated.</p>
          </>
        ) : (
          <p className="text-moss">{plan.message}</p>
        )}
      </div>

      {plan.state === "ready" && plan.hasRounding && (
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 size-5 shrink-0 accent-ink" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>These percentages don’t divide evenly, so some amounts were rounded up by 0.000001 USDC to reach the exact total. I’ve checked the amounts above.</span>
        </label>
      )}
      {problem && <Notice tone="problem">{problem}</Notice>}
      <button type="submit" className="btn btn-primary w-full sm:w-fit" disabled={busy}>{busy ? "Creating" : "Create payday"}</button>
    </form>
  );
}

type Preview = { state: "ready"; amounts: bigint[]; hasRounding: boolean } | { state: "incomplete"; message: string };

function preview(total: string, mode: "percent" | "fixed", rows: Row[]): Preview {
  if (!total.trim()) return { state: "incomplete", message: "Enter the total to see how it splits." };
  try {
    const amount = parsePositiveUsdc(total);
    if (rows.some((r) => !r.value.trim())) return { state: "incomplete", message: `${formatUsdc(amount)} USDC to split. Give everyone ${mode === "percent" ? "a percentage" : "an amount"}.` };
    if (findDuplicateEmails(rows.map((r) => r.email)).length > 0) return { state: "incomplete", message: "The same email is on this payday twice." };
    if (mode === "percent") {
      const { amounts, hasRounding } = splitByBps(amount, rows.map((r) => parsePercent(r.value)));
      return { state: "ready", amounts, hasRounding };
    }
    const amounts = rows.map((r) => parsePositiveUsdc(r.value));
    const { remaining } = checkFixedSplit(amount, amounts);
    if (remaining > 0n) return { state: "incomplete", message: `${formatUsdc(remaining)} USDC still to allocate.` };
    if (remaining < 0n) return { state: "incomplete", message: `That’s ${formatUsdc(sum(amounts) - amount)} USDC more than the total.` };
    return { state: "ready", amounts, hasRounding: false };
  } catch (error) {
    return { state: "incomplete", message: messageOf(error) };
  }
}
