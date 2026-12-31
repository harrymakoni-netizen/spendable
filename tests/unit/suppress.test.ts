import { describe, expect, it } from "vitest";
import { suppress, type RawFigures } from "@/domain/suppress";

const raw: RawFigures = { invited: 40, decisions: 25, choseSolana: 15, settledBase: 10, settledSolana: 15, netSolanaMicro: 5_384_123_456n, cardOrders: 8, repeatTeams: 5, timed: 20, medianMinutes: 3.4 };

describe("hiding small groups", () => {
  it("shows a big enough group as it is, with pay rounded down", () => {
    expect(suppress(raw)).toEqual({ invited: 40, decisions: 25, choseSolana: 15, settledBase: 10, settledSolana: 15, netSolanaMicro: 5_350_000_000n, cardOrders: 8, repeatTeams: 5, medianMinutes: 3 });
  });
  it("shows a counted zero as zero", () => {
    const zero = suppress({ invited: 0, decisions: 0, choseSolana: 0, settledBase: 0, settledSolana: 0, netSolanaMicro: 0n, cardOrders: 0, repeatTeams: 0, timed: 0, medianMinutes: null });
    expect(zero).toEqual({ invited: 0, decisions: 0, choseSolana: 0, settledBase: 0, settledSolana: 0, netSolanaMicro: 0n, cardOrders: 0, repeatTeams: 0, medianMinutes: null });
  });
  it("hides a figure when subtracting would reveal the hidden one", () => {
    expect(suppress({ ...raw, decisions: 10, choseSolana: 8, settledBase: 0, settledSolana: 0 }).choseSolana).toBeNull(); // 2 on Base
    expect(suppress({ ...raw, invited: 27 })).toMatchObject({ invited: null, decisions: 25 }); // 2 undecided
    expect(suppress({ ...raw, choseSolana: 23, settledSolana: 23, settledBase: 0 })).toMatchObject({ choseSolana: null, settledBase: null, settledSolana: null, netSolanaMicro: null, cardOrders: null });
    expect(suppress({ ...raw, cardOrders: 13 }).cardOrders).toBeNull(); // 2 paid on Solana without a card
  });
  it("never lets any pair of shown figures give away a group of one to four", () => {
    const pairs = [["invited", "decisions"], ["decisions", "choseSolana"], ["choseSolana", "settledSolana"], ["settledSolana", "cardOrders"]] as const;
    let shown = 0;
    for (let decisions = 0; decisions <= 14; decisions++) for (let choseSolana = 0; choseSolana <= decisions; choseSolana++) for (let settledSolana = 0; settledSolana <= choseSolana; settledSolana += 1)
      for (const settledBase of [0, decisions - choseSolana]) for (const extra of [0, 2, 6]) for (const cardOrders of [0, settledSolana, Math.max(0, settledSolana - 2)]) {
        const out = suppress({ ...raw, invited: decisions + extra, decisions, choseSolana, settledSolana, settledBase, cardOrders, netSolanaMicro: 1n });
        for (const key of ["invited", "decisions", "choseSolana", "settledBase", "settledSolana", "cardOrders"] as const) {
          const value = out[key];
          if (value !== null) { shown++; expect(value === 0 || value >= 5).toBe(true); }
        }
        for (const [whole, part] of pairs) {
          const [a, b] = [out[whole], out[part]];
          if (a === null || b === null || b === 0) continue; // “none of 12” names no small group
          expect(a - b === 0 || a - b >= 5, `${whole} ${a}, ${part} ${b}`).toBe(true);
        }
        if (out.choseSolana !== null && out.decisions !== null && out.choseSolana === 0) expect(out.decisions === 0 || out.decisions >= 5).toBe(true);
      }
    expect(shown).toBeGreaterThan(1_000);
  });
});
