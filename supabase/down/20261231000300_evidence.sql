-- Undoes supabase/migrations/20261231000300_evidence.sql. Deploy the previous version of the app first.
alter table public.card_orders drop column completed_at;
alter table public.webhook_events drop column order_id;
alter table public.profiles drop column public_proof_consent_at;
update spendable_internal.schema_version set version = 2;
do $$ begin
  if to_regclass('spendable_internal.migrations') is not null then
    delete from spendable_internal.migrations where name = '20261231000300_evidence.sql';
  end if;
end $$;
