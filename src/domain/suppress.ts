/** Groups smaller than this are never shown, directly or by subtracting one figure from another. */
export const SMALLEST_GROUP = 5;

export type RawFigures = {
  invited: number;
  decisions: number;
  choseSolana: number;
  settledBase: number;
  settledSolana: number;
  netSolanaMicro: bigint;
  cardOrders: number;
  repeatTeams: number;
  timed: number;
  medianMinutes: number | null;
};
/** Null means hidden. Zero means a query really found none. */
export type Figures = {
  invited: number | null;
  decisions: number | null;
  choseSolana: number | null;
  settledBase: number | null;
  settledSolana: number | null;
  /** Rounded down to the nearest 50 USDC, so watching it change doesn’t give away one person’s pay. */
  netSolanaMicro: bigint | null;
  cardOrders: number | null;
  repeatTeams: number | null;
  medianMinutes: number | null;
};

const small = (n: number) => n > 0 && n < SMALLEST_GROUP;
const alone = (n: number) => (small(n) ? null : n);
const STEP = 50_000_000n;

export function suppress(raw: RawFigures): Figures {
  const decisions = alone(raw.decisions);
  // Showing 8 of 10 would say that exactly 2 chose Base.
  const choseSolana = decisions === null || small(raw.choseSolana) || small(raw.decisions - raw.choseSolana) ? null : raw.choseSolana;
  // Showing 22 decided of 24 invited would single out the 2 who didn’t. The headline figure stays, this one goes.
  const invited = decisions !== null && small(raw.invited - raw.decisions) ? null : alone(raw.invited);

  // The two networks are shown together or not at all, and only if they don’t give away a hidden choice.
  const chosenBase = raw.decisions - raw.choseSolana;
  const settledSafe =
    !small(raw.settledBase) && !small(raw.settledSolana) &&
    (choseSolana !== null || raw.settledBase + raw.settledSolana === 0) &&
    !(raw.settledSolana > 0 && small(raw.choseSolana - raw.settledSolana)) &&
    !(raw.settledBase > 0 && small(chosenBase - raw.settledBase));
  const settledBase = settledSafe ? raw.settledBase : null;
  const settledSolana = settledSafe ? raw.settledSolana : null;

  const cardOrders = raw.cardOrders === 0 ? 0 : settledSolana === null || small(raw.cardOrders) || small(raw.settledSolana - raw.cardOrders) ? null : raw.cardOrders;
  return {
    invited, decisions, choseSolana, settledBase, settledSolana, cardOrders,
    netSolanaMicro: settledSolana === null ? null : (raw.netSolanaMicro / STEP) * STEP,
    repeatTeams: alone(raw.repeatTeams),
    medianMinutes: decisions === null || raw.timed < SMALLEST_GROUP || raw.medianMinutes === null ? null : Math.round(raw.medianMinutes),
  };
}
