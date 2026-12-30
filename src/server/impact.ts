import "server-only";
import { env } from "@/config/env";
import { db } from "./db";

/** Counts under this are withheld, so a figure can’t point at one person. */
export const SMALLEST_GROUP = 5;

export type Count = { value: number; withheld: boolean };

export type Impact = {
  environment: "testnet" | "local_stack";
  invited: Count;
  decisions: Count;
  choseSolana: Count;
  settledBase: Count;
  settledSolana: Count;
  netSolanaMicro: string | null;
  cardOrders: Count;
  repeatTeams: Count;
  medianMinutesToDecide: number | null;
};

/** Zero is shown as zero. One to four is shown as “fewer than 5”. */
export function guard(value: number): Count {
  return value > 0 && value < SMALLEST_GROUP ? { value: SMALLEST_GROUP, withheld: true } : { value, withheld: false };
}

/**
 * Real people only. Leaves out staff, staff-run paydays, approved testers who
 * invite themselves, and anything recorded in the other environment.
 */
export async function getImpact(): Promise<Impact> {
  const environment = env().environment;
  const [row] = await db()<
    {
      invited: number; decisions: number; solana: number; settled_base: number; settled_solana: number; net_solana: string;
      repeat_teams: number; median_minutes: number | null;
    }[]
  >`
    with counted as (
      select a.*, d.team_id from public.allocations a
      join public.distributions d on d.id = a.distribution_id
      left join public.profiles p on p.id = a.recipient_id
      where d.environment = ${environment} and not d.is_test and not coalesce(p.is_staff, false)
        and a.recipient_id is distinct from d.created_by
        and not exists (select 1 from public.tester_access t where t.email = a.email and t.is_staff)
    ),
    first_choice as (
      select distinct on (recipient_id) recipient_id, chain, id from counted
      where recipient_id is not null and agreed_at is not null order by recipient_id, agreed_at
    ),
    timing as (
      select extract(epoch from (agreed.at - opened.at)) / 60 as minutes
      from first_choice f
      join public.usage_events opened on opened.allocation_id = f.id and opened.name = 'invite_opened'
      join public.usage_events agreed on agreed.allocation_id = f.id and agreed.name = 'terms_agreed'
    )
    select
      (select count(distinct email)::int from counted c where exists (select 1 from public.invites i where i.allocation_id = c.id)) as invited,
      (select count(*)::int from first_choice) as decisions,
      (select count(*)::int from first_choice where chain = 'solana') as solana,
      (select count(distinct recipient_id)::int from counted where received_at is not null and chain = 'base') as settled_base,
      (select count(distinct recipient_id)::int from counted where received_at is not null and chain = 'solana') as settled_solana,
      (select coalesce(sum(received_net_micro), 0)::text from counted where received_at is not null and chain = 'solana') as net_solana,
      (select count(*)::int from (select team_id from counted where received_at is not null group by team_id having count(distinct distribution_id) > 1) t) as repeat_teams,
      (select percentile_cont(0.5) within group (order by minutes) from timing) as median_minutes`;
  const [cards] = await db()<{ n: number }[]>`
    select count(distinct o.user_id)::int as n from public.card_orders o join public.profiles p on p.id = o.user_id
    where o.status = 'completed' and o.environment = ${environment} and not o.is_test and not p.is_staff and o.allocation_id is not null`;

  const settledSolana = guard(row!.settled_solana);
  const decisions = guard(row!.decisions);
  return {
    environment,
    invited: guard(row!.invited),
    decisions,
    choseSolana: decisions.withheld ? { value: SMALLEST_GROUP, withheld: true } : guard(row!.solana),
    settledBase: guard(row!.settled_base),
    settledSolana,
    netSolanaMicro: settledSolana.withheld ? null : row!.net_solana,
    cardOrders: guard(cards!.n),
    repeatTeams: guard(row!.repeat_teams),
    medianMinutesToDecide: decisions.withheld || row!.median_minutes === null ? null : Math.round(Number(row!.median_minutes)),
  };
}
