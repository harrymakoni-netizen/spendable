"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, messageOf } from "@/lib/api";
import { Notice } from "../ui";

/** Email code sign-in. Says the same thing whether or not the address was invited. */
export function SignIn({ intro, emailHint, local }: { intro: string; emailHint?: string; local: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="grid max-w-md gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (!sent) {
            await api("auth/code", { body: { email: email.trim() } });
            setSent(true);
          } else {
            await api("auth/verify", { body: { email: email.trim(), code: code.trim() } });
            router.refresh();
          }
        });
      }}
    >
      <p>{intro}</p>
      <div>
        <label htmlFor="email" className="font-medium">Email address</label>
        {emailHint && <p className="text-[0.9375rem] text-moss">The invitation was sent to {emailHint}</p>}
        <input id="email" className="field mt-1" type="email" autoComplete="email" required readOnly={sent} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {sent && (
        <div>
          <label htmlFor="code" className="font-medium">Code from the email</label>
          <input id="code" className="field figures mt-1" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6,10}" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          <p className="mt-1 text-[0.9375rem] text-moss">
            {again ? "If that address was invited, a new code is on its way. Only the latest one works." : "If that address was invited, a code is on its way. It can take a minute."}
            {local && " Local server: codes are written to .local/outbox.log."}
          </p>
        </div>
      )}
      {problem && <Notice tone="problem">{problem}</Notice>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "One moment" : sent ? "Sign in" : "Email me a code"}</button>
        {sent && (
          <>
            <button type="button" className="link min-h-11" disabled={busy} onClick={() => void run(async () => { await api("auth/code", { body: { email: email.trim() } }); setCode(""); setAgain(true); })}>Send a new code</button>
            <button type="button" className="link min-h-11" disabled={busy} onClick={() => { setSent(false); setAgain(false); setCode(""); setProblem(null); }}>Use a different email</button>
          </>
        )}
      </div>
    </form>
  );
}

export function SignOut({ email }: { email: string }) {
  const router = useRouter();
  return (
    <p className="text-[0.9375rem] wrap-anywhere text-moss">
      Signed in as {email}.{" "}
      <button type="button" className="link min-h-11" onClick={() => void api("auth/signout").finally(() => router.refresh())}>Sign out</button>
    </p>
  );
}
