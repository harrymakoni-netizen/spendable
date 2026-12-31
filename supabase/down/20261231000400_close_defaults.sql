-- Undoes supabase/migrations/20261231000400_close_defaults.sql. Deploy the previous version of the app first.
grant execute on function public.is_team_lead(uuid), public.leads_distribution(uuid),
  public.leads_allocation(uuid), public.receives_allocation(uuid) to anon;
grant all on all sequences in schema public to anon, authenticated;
update spendable_internal.schema_version set version = 3;
do $$ begin
  if to_regclass('spendable_internal.migrations') is not null then
    delete from spendable_internal.migrations where name = '20261231000400_close_defaults.sql';
  end if;
end $$;
