-- A version the app can check, consent for the public proof page, and when a card order finished.
-- Undo with supabase/down/20261231000300_evidence.sql.

create schema if not exists spendable_internal;
create table if not exists spendable_internal.schema_version (
  only_row boolean primary key default true check (only_row),
  version int not null
);
insert into spendable_internal.schema_version (version) values (3)
  on conflict (only_row) do update set version = excluded.version;
revoke all on schema spendable_internal from public;

-- Set only by the account holder’s own say-so, and only ever used for staff demonstration accounts.
alter table public.profiles add column public_proof_consent_at timestamptz;

-- Our own order number from the event, for one that arrives before the order’s reply.
alter table public.webhook_events add column order_id uuid;

alter table public.card_orders add column completed_at timestamptz;
update public.card_orders set completed_at = updated_at where status = 'completed';
