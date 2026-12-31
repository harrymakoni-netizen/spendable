-- LOCAL ONLY. Recreates the small part of Supabase that the migrations rely on
-- (roles, auth.users, auth.uid()). Never run this against a Supabase project.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase opens every new table, function and sequence to these roles by name. Copied here so that
-- a migration which forgets to close one fails the tests, not only Supabase’s own security check.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Stand-in for Supabase email codes. Used only with AUTH_PROVIDER=local.
create table if not exists auth.local_otps (
  email text primary key,
  code_hash bytea not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);
