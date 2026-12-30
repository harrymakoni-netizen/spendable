-- Spendable core schema.
-- All USDC amounts are integer micro-units, all card amounts integer cents.

create extension if not exists pgcrypto;

create type public.chain as enum ('base', 'solana');
create type public.record_environment as enum ('testnet', 'local_stack');

create domain public.micro_usdc as numeric(20, 0) check (value >= 0);
create domain public.usd_cents as numeric(14, 0) check (value >= 0);

/* ---------- people ---------- */

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  is_staff boolean not null default false,
  usage_consent boolean not null default false,
  usage_consent_at timestamptz,
  -- Self-reported, and kept apart from anything observed on chain.
  says_first_time_solana boolean,
  created_at timestamptz not null default now()
);

-- Who may use integration mode. Recipients get in through their invitation instead.
create table public.tester_access (
  email text primary key check (email = lower(email)),
  is_staff boolean not null default false,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.app_sessions (
  id_hash bytea primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  email text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on public.app_sessions (user_id);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'lead' check (role in ('lead')),
  primary key (team_id, user_id)
);
create index on public.team_members (user_id);

create table public.payday_templates (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  -- Names and shares only: [{ "name": "Tari", "bps": 5000 }]
  shares jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.payday_templates (team_id);

/* ---------- paydays ---------- */

create table public.distributions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  total_micro public.micro_usdc not null check (total_micro > 0),
  source_address text not null check (source_address ~ '^0x[0-9a-fA-F]{40}$'),
  environment public.record_environment not null,
  is_test boolean not null default false,
  rounding_confirmed boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index on public.distributions (team_id);

create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  distribution_id uuid not null references public.distributions (id) on delete cascade,
  position int not null check (position between 0 and 4),
  display_name text not null check (length(display_name) between 1 and 60),
  email text not null check (email = lower(email)),
  gross_micro public.micro_usdc not null check (gross_micro > 0),
  share_bps int check (share_bps between 1 and 10000),
  -- Bumped whenever the amount or destination changes. Consent names one revision.
  revision int not null default 1,

  recipient_id uuid references public.profiles (id) on delete set null,
  chain public.chain,
  chosen_at timestamptz,
  destination_address text,
  wallet_proof_id uuid,

  agreed_revision int,
  agreed_at timestamptz,
  agreed_min_net_micro public.micro_usdc,
  agreed_max_fee_micro public.micro_usdc,

  locked_at timestamptz,
  locked_snapshot jsonb,

  attention text check (length(attention) <= 200),
  received_at timestamptz,
  received_net_micro public.micro_usdc,
  created_at timestamptz not null default now(),

  unique (distribution_id, position),
  unique (distribution_id, email),
  check ((locked_at is null) = (locked_snapshot is null)),
  check (locked_at is null or agreed_revision = revision)
);
create index on public.allocations (recipient_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.allocations (id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  opened_at timestamptz,
  claimed_by uuid references public.profiles (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
-- One usable link per person at a time.
create unique index one_live_invite on public.invites (allocation_id) where revoked_at is null;

create table public.invite_sessions (
  id_hash bytea primary key,
  invite_id uuid not null references public.invites (id) on delete cascade,
  expires_at timestamptz not null
);
create index on public.invite_sessions (invite_id);

create table public.wallet_challenges (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.allocations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  chain public.chain not null,
  address text not null,
  nonce text not null unique,
  message text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.wallet_challenges (allocation_id);
create index on public.wallet_challenges (user_id);

create table public.wallet_proofs (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null unique references public.wallet_challenges (id) on delete cascade,
  allocation_id uuid not null references public.allocations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  chain public.chain not null,
  address text not null,
  verified_at timestamptz not null default now()
);
create index on public.wallet_proofs (allocation_id);
create index on public.wallet_proofs (user_id);
alter table public.allocations
  add foreign key (wallet_proof_id) references public.wallet_proofs (id) on delete set null;

/* ---------- payouts ---------- */

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.allocations (id) on delete cascade,
  revision int not null,
  chain public.chain not null,
  gross_micro public.micro_usdc not null,
  protocol_fee_micro public.micro_usdc not null,
  forward_fee_micro public.micro_usdc not null,
  max_fee_micro public.micro_usdc not null,
  min_net_micro public.micro_usdc not null,
  creates_account boolean not null default false,
  finality_threshold int,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (max_fee_micro + min_net_micro = gross_micro)
);
create index on public.quotes (allocation_id, created_at desc);

create type public.attempt_state as enum (
  'prepared',            -- exact call built, wallet not opened yet
  'signature_requested', -- wallet opened; a payment may or may not exist
  'submitted',           -- we have a hash, not verified
  'source_confirmed',    -- the Base transaction is verified
  'attested',            -- Circle has attested the transfer
  'delivering',          -- a Solana transaction exists, not final
  'received',            -- verified in the recipient’s account
  'rejected',            -- wallet refused and chain agrees nothing was sent
  'released',            -- lead abandoned it and chain agrees nothing was sent
  'failed',              -- the transaction reverted, no funds moved
  'needs_attention'      -- funds may have moved; a person has to look
);

create table public.payout_attempts (
  id uuid primary key default gen_random_uuid(),
  operation_key uuid not null unique default gen_random_uuid(),
  allocation_id uuid not null references public.allocations (id) on delete cascade,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  revision int not null,
  chain public.chain not null,
  state public.attempt_state not null default 'prepared',
  expected jsonb not null,
  call jsonb not null,
  prepared_block numeric(20, 0) not null,
  prepared_nonce int not null,
  signature_requested_at timestamptz,
  source_tx_hash text,
  message_nonce text,
  message_body text,
  attestation text,
  forward_state text,
  destination_tx text,
  net_micro public.micro_usdc,
  last_error text check (length(last_error) <= 200),
  checks int not null default 0,
  next_check_at timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.payout_attempts (quote_id);
create index on public.payout_attempts (next_check_at) where state in ('signature_requested', 'submitted', 'source_confirmed', 'attested', 'delivering');
-- The rule that prevents paying twice: one attempt that might hold funds per person.
create unique index one_open_attempt on public.payout_attempts (allocation_id)
  where state not in ('rejected', 'released', 'failed');

create table public.operation_journal (
  id bigint generated always as identity primary key,
  operation_key uuid not null,
  event text not null check (length(event) <= 80),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on public.operation_journal (operation_key);

create table public.chain_receipts (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.payout_attempts (id) on delete cascade,
  chain public.chain not null,
  leg text not null check (leg in ('source', 'destination')),
  tx_hash text not null,
  log_index int not null default 0,
  amount_micro public.micro_usdc not null,
  block numeric(20, 0) not null,
  environment public.record_environment not null,
  verified_at timestamptz not null default now(),
  -- One on-chain event can settle one payment, once.
  unique (chain, tx_hash, log_index),
  unique (attempt_id, leg)
);

/* ---------- cards ---------- */

create table public.card_references (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider_card_id text not null unique,
  last4 text check (last4 ~ '^\d{4}$'),
  status text not null,
  frozen boolean not null default false,
  activation_pending boolean not null default false,
  balance_cents public.usd_cents,
  environment public.record_environment not null,
  created_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);
create index on public.card_references (user_id);

create type public.card_order_status as enum
  ('creating', 'waiting', 'paid', 'processing', 'completed', 'failed', 'expired', 'underpaid');

create table public.card_orders (
  id uuid primary key default gen_random_uuid(),
  operation_key uuid not null unique default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  allocation_id uuid references public.allocations (id) on delete set null,
  card_id uuid references public.card_references (id) on delete set null,
  purpose text not null check (purpose in ('card', 'topup')),
  credit_cents public.usd_cents not null check (credit_cents > 0),
  estimated_total_cents public.usd_cents not null,
  price_cents public.usd_cents,
  fee_cents public.usd_cents,
  pay_amount_micro public.micro_usdc,
  received_micro public.micro_usdc,
  provider_payment_id text unique,
  status public.card_order_status not null default 'creating',
  pay_requested_at timestamptz,
  expires_at timestamptz,
  last_error text check (length(last_error) <= 200),
  environment public.record_environment not null,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.card_orders (user_id, created_at desc);
create index on public.card_orders (allocation_id);
create index on public.card_orders (card_id);
create unique index one_open_card_order on public.card_orders (user_id)
  where status in ('creating', 'waiting', 'paid', 'processing');

create table public.webhook_events (
  provider text not null,
  event_id text not null,
  type text not null,
  payment_id text,
  card_id text,
  event_created_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  attempts int not null default 0,
  primary key (provider, event_id)
);
create index on public.webhook_events (received_at) where processed_at is null;

/* ---------- evidence and limits ---------- */

create table public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  allocation_id uuid references public.allocations (id) on delete cascade,
  name text not null check (name in ('invite_opened', 'choice_saved', 'wallet_verified', 'terms_agreed', 'feedback')),
  environment public.record_environment not null,
  at timestamptz not null default now(),
  unique (allocation_id, name)
);
create index on public.usage_events (user_id);

create table public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (bucket, window_start)
);
