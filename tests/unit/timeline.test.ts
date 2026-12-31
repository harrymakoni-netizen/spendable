import { describe, expect, it } from "vitest";
import { buildTimeline, type TimelineFacts } from "@/domain/timeline";
import type { AttemptState } from "@/domain/status";

const facts: TimelineFacts = { chain: "solana", agreedAt: "2026-12-31T10:00:00Z", minimumMicro: "359000000", state: null, reportedTx: null, forwardFailed: false, times: {}, source: null, destination: null };
const states = (f: Partial<TimelineFacts>) => buildTimeline({ ...facts, ...f }).map((s) => s.state);

describe("receipt timeline", () => {
  it("never offers a hash as checked unless we have our own receipt", () => {
    for (const state of ["submitted", "source_confirmed", "attested", "delivering", "needs_attention", "failed"] as AttemptState[]) {
      const steps = buildTimeline({ ...facts, state, reportedTx: "0xabc" });
      expect(steps.flatMap((s) => (s.tx ? [s.tx.verified] : [])).every((v) => v === false)).toBe(true);
    }
    const done = buildTimeline({ ...facts, state: "received", reportedTx: "0xabc", source: { hash: "0xabc", at: "t1" }, destination: { hash: "5V", at: "t2", micro: "359100000" } });
    expect(done.map((s) => s.tx?.verified)).toEqual([undefined, undefined, true, undefined, true]);
    expect(done.every((s) => s.state === "done")).toBe(true);
  });
  it("moves one step at a time", () => {
    expect(states({})).toEqual(["done", "next", "next", "next", "next"]);
    expect(states({ state: "signature_requested" })).toEqual(["done", "problem", "next", "next", "next"]);
    expect(states({ state: "submitted" })).toEqual(["done", "done", "now", "next", "next"]);
    const source = { hash: "0x1", at: "t" };
    expect(states({ state: "source_confirmed", source })).toEqual(["done", "done", "done", "now", "next"]);
    expect(states({ state: "attested", source, times: { attested: "t" } })).toEqual(["done", "done", "done", "done", "now"]);
    expect(states({ state: "attested", source, times: { attested: "t" }, forwardFailed: true })).toEqual(["done", "done", "done", "done", "problem"]);
    expect(states({ state: "failed" })).toEqual(["done", "done", "problem", "next", "next"]);
  });
  it("is shorter for Base, and empty before anyone agrees", () => {
    expect(buildTimeline({ ...facts, chain: "base", state: "submitted" }).map((s) => s.label)).toEqual(["Agreed to a minimum", "Signed by the sender", "Confirmed on Base"]);
    expect(buildTimeline({ ...facts, agreedAt: null })).toEqual([]);
  });
});
