-- Row level security. People reach data as `authenticated` with their own id;
-- state changes go through the server, which runs as the table owner.
-- Nothing here grants anon anything.

create or replace function public.is_team_lead(team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members m where m.team_id = team and m.user_id = auth.uid())
$$;

create or replace function public.leads_distribution(distribution uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.distributions d
    join public.team_members m on m.team_id = d.team_id
    where d.id = distribution and m.user_id = auth.uid()
  )
$$;

create or replace function public.leads_allocation(allocation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.allocations a
    join public.distributions d on d.id = a.distribution_id
    join public.team_members m on m.team_id = d.team_id
    where a.id = allocation and m.user_id = auth.uid()
  )
$$;

create or replace function public.receives_allocation(allocation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allocations a where a.id = allocation and a.recipient_id = auth.uid())
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','tester_access','app_sessions','teams','team_members','payday_templates','distributions',
    'allocations','invites','invite_sessions','wallet_challenges','wallet_proofs','quotes','payout_attempts',
    'operation_journal','chain_receipts','card_references','card_orders','webhook_events','usage_events','rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

revoke execute on function public.is_team_lead(uuid), public.leads_distribution(uuid),
  public.leads_allocation(uuid), public.receives_allocation(uuid) from public;
grant execute on function public.is_team_lead(uuid), public.leads_distribution(uuid),
  public.leads_allocation(uuid), public.receives_allocation(uuid) to authenticated, service_role;

grant select on public.profiles, public.teams, public.team_members, public.payday_templates, public.distributions,
  public.allocations, public.wallet_proofs, public.quotes, public.payout_attempts, public.chain_receipts,
  public.card_references, public.card_orders to authenticated;
-- Leads can see the state of a link, never the token hash.
grant select (id, allocation_id, expires_at, revoked_at, opened_at, claimed_at, created_at) on public.invites to authenticated;

create policy own_profile on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy lead_team on public.teams for select to authenticated using (public.is_team_lead(id));
create policy own_membership on public.team_members for select to authenticated using (user_id = (select auth.uid()));
create policy lead_templates on public.payday_templates for select to authenticated using (public.is_team_lead(team_id));
create policy lead_distributions on public.distributions for select to authenticated using (public.is_team_lead(team_id));

-- A recipient sees their own row and nobody else’s. A lead sees the rows they are paying.
create policy lead_allocations on public.allocations for select to authenticated using (public.leads_distribution(distribution_id));
create policy own_allocations on public.allocations for select to authenticated using (recipient_id = (select auth.uid()));
create policy lead_invites on public.invites for select to authenticated using (public.leads_allocation(allocation_id));

create policy own_proofs on public.wallet_proofs for select to authenticated using (user_id = (select auth.uid()));
create policy lead_quotes on public.quotes for select to authenticated using (public.leads_allocation(allocation_id));
create policy own_quotes on public.quotes for select to authenticated using (public.receives_allocation(allocation_id));
create policy lead_attempts on public.payout_attempts for select to authenticated using (public.leads_allocation(allocation_id));
create policy own_attempts on public.payout_attempts for select to authenticated using (public.receives_allocation(allocation_id));
create policy party_receipts on public.chain_receipts for select to authenticated using (
  exists (select 1 from public.payout_attempts p where p.id = attempt_id)
);

-- Cards belong to one person. There is deliberately no policy for leads.
create policy own_cards on public.card_references for select to authenticated using (user_id = (select auth.uid()));
create policy own_card_orders on public.card_orders for select to authenticated using (user_id = (select auth.uid()));
