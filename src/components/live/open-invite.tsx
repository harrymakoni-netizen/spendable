"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, messageOf } from "@/lib/api";
import { Notice } from "../ui";
import { SignOut } from "./sign-in";

/** Opening takes a press, so link previews and scanners can’t use the invitation up. */
export function OpenInvite({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="mt-6 grid justify-items-start gap-4">
      {problem && <Notice tone="problem">{problem}</Notice>}
      <button
        type="button"
        className="btn btn-primary w-full sm:w-auto"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setProblem(null);
          // Replaces this address in the history so the private link doesn’t linger.
          api("claims/open", { body: { token } }).then(() => router.replace("/claim/open"), (e: unknown) => { setProblem(messageOf(e)); setBusy(false); });
        }}
      >
        {busy ? "Opening" : "Open my invitation"}
      </button>
    </div>
  );
}

export function BindInvite({ email }: { email: string }) {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<{ allocationId: string }>("claims/bind").then(({ allocationId }) => router.replace(`/claim/open?payment=${allocationId}`), (e: unknown) => setProblem(messageOf(e)));
  }, [router]);
  return problem ? (
    <div className="grid gap-4">
      <Notice tone="problem">{problem}</Notice>
      <SignOut email={email} />
    </div>
  ) : (
    <p role="status">Opening your invitation.</p>
  );
}
