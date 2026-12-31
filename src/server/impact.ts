import "server-only";
import { env } from "@/config/env";
import { suppress, type Figures } from "@/domain/suppress";
import { db } from "./db";

export type Impact = Figures & { environment: "testnet" | "local_stack"; since: string | null; asOf: string };

/**
 * Real invited people only. Leaves out staff and anything they run, people paying
 * themselves or their own team, and records from the other environment. The guided
 * example never reaches the database, so there is nothing of it to leave out.
 */
export async function getImpact(): Promise<Impact> {
  const environment = env().environment;
  const [row] = await db()<
    {
      invited: number; decisions: number; solana: number; settled_base: number; settled_solana: number; net_solana: string;
      card_orders: number; repeat_teams: number; timed: number; median_minutes: number | null; since: Date | null; as_of: Date;
    }[]
  >`
    with counted as (
      select a.*, d.team_id from public.allocations a
      join public.distributions d on d.id = a.distribution_id
      left join public.profiles p on p.id = a.recipient_id
      where d.environment = ${environment} and not d.is_test and not coalesce(p.is_staff, false)
        and not exists (select 1 from public.team_members m where m.team_id = d.team_id and m.user_id = a.recipient_id)
        and not exists (select 1 from public.tester_access t where t.email = a.email and t.is_staff)
        and not exists (select 1 from public.profiles l where l.id = d.created_by and l.is_staff)
    ),
    -- One decision per person, ever: the first they agreed to.
    first_choice as (
      select distinct on (recipient_id) recipient_id, chain, id from counted
      where recipient_id is not null and agreed_at is not null order by recipient_id, agreed_at
    ),
    timing as (
      select extract(epoch from (agreed.at - opened.at)) / 60 as minutes
      from first_choice f
      join public.usage_events opened on opened.allocation_id = f.id and opened.name = 'invite_opened'
      join public.usage_events agreed on agreed.allocation_id = f.id and agreed.name = 'terms_agreed'
    ),
    -- Counted only with our own finalised receipt behind it, not a status alone.
    paid as (
      select c.recipient_id, c.chain, c.received_at, c.received_net_micro, c.team_id, c.distribution_id from counted c
      where c.received_at is not null and exists (
        select 1 from public.payout_attempts p join public.chain_receipts r on r.attempt_id = p.id
        where p.allocation_id = c.id and r.environment = ${environment}
          and r.leg = case when c.chain = 'solana' then 'destination' else 'source' end)
    )
    select
      (select count(distinct email)::int from counted c where exists (select 1 from public.invites i where i.allocation_id = c.id)) as invited,
      (select count(*)::int from first_choice) as decisions,
      (select count(*)::int from first_choice where chain = 'solana') as solana,
      (select count(distinct recipient_id)::int from paid where chain = 'base') as settled_base,
      (select count(distinct recipient_id)::int from paid where chain = 'solana') as settled_solana,
      (select coalesce(sum(received_net_micro), 0)::text from paid where chain = 'solana') as net_solana,
      (select count(distinct o.user_id)::int from public.card_orders o join paid s on s.recipient_id = o.user_id and s.chain = 'solana'
        where o.status = 'completed' and o.environment = ${environment} and not o.is_test and o.completed_at >= s.received_at) as card_orders,
      (select count(*)::int from (select team_id from paid group by team_id having count(distinct distribution_id) > 1) t) as repeat_teams,
      (select count(*)::int from timing) as timed,
      (select percentile_cont(0.5) within group (order by minutes) from timing) as median_minutes,
      (select min(i.created_at) from public.invites i join counted c on c.id = i.allocation_id) as since,
      now() as as_of`;
  const r = row!;
  return {
    environment,
    since: r.since?.toISOString() ?? null,
    asOf: r.as_of.toISOString(),
    ...suppress({
      invited: r.invited, decisions: r.decisions, choseSolana: r.solana, settledBase: r.settled_base, settledSolana: r.settled_solana,
      netSolanaMicro: BigInt(r.net_solana), cardOrders: r.card_orders, repeatTeams: r.repeat_teams, timed: r.timed,
      medianMinutes: r.median_minutes === null ? null : Number(r.median_minutes),
    }),
  };
}
