-- Supabase grants every new function and sequence in public to anon and authenticated by name, so
-- revoking from public alone left them callable. Signed out, the four helpers only ever answered false.
-- Undo with supabase/down/20261231000400_close_defaults.sql.

revoke execute on function public.is_team_lead(uuid), public.leads_distribution(uuid),
  public.leads_allocation(uuid), public.receives_allocation(uuid) from anon;
revoke all on all sequences in schema public from anon, authenticated;

insert into spendable_internal.schema_version (version) values (4)
  on conflict (only_row) do update set version = excluded.version;
