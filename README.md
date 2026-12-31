# Spendable

**One payday. Everyone chooses.**

A small agency gets paid in USDC on Base. The lead splits it, and each teammate privately chooses to receive their share on Base or Solana. Someone paid on Solana can then put part of it on a reusable Vibed virtual card. The client changes nothing.

Built for the Vibed Hackathon, track *Bring users to Solana*. Test networks only: this build has no way to move real money.

## Try it

Live demo: https://spendable-ten.vercel.app/demo

Or run it yourself:

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000/demo. No keys, database, wallet or email. Needs Node 22 or newer and pnpm 10.

## Run the whole live flow on your computer

```bash
pnpm local
```

This starts a real Postgres, a real local EVM (anvil, chain 84532) and stand-ins for Solana, Circle and Vibed. Sign in as `lead@example.com`; codes appear in `.local/outbox.log`. Everything is wiped on each start, and every screen says it's local. To sign payments, import anvil's published first test key into a spare wallet profile and point its Base Sepolia RPC at `http://127.0.0.1:8545`.

## Connect the real test networks

1. [docs/PILOT_SETUP.md](docs/PILOT_SETUP.md): every setting, where it comes from, and one ordered checklist. `pnpm verify:config` checks each on its own.
2. [docs/TESTNET_RUNBOOK.md](docs/TESTNET_RUNBOOK.md): your first real Base Sepolia to Solana devnet transfers.
3. [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md), "Prove it": a real order in Vibed's sandbox.

Steps 2 and 3 save what the providers returned in `evidence/`, labelled with where it ran.

## Commands

| Command | What it does |
|---|---|
| `pnpm check` | Lint, types, unit and integration tests, build, browser tests |
| `pnpm test:unit` | Money, split, demo, provider and config tests |
| `pnpm test:integration` | Payout, access, card and webhook tests on real Postgres and a local EVM |
| `pnpm test:e2e` | Browser tests. Run `pnpm build` first. Set `PLAYWRIGHT_CHROMIUM` to reuse an installed Chromium, or run `pnpm exec playwright install chromium` |
| `pnpm pilot:access` | Add, revoke or list testers |
| `pnpm pilot:delete` | Delete one person's data |
| `pnpm pilot:proof` | Show your own demonstration payments on `/verify` |
| `pnpm verify:webhook` | Check the webhook address with events we sign ourselves |
| `pnpm preview:file` | Pack the example into one offline HTML file |

## If something goes wrong

| What you see | What to do |
|---|---|
| "Your payment isn't clear yet" | Press **Check Base again**. Only use **I didn't send it** after checking your wallet. The app looks at Base before it lets you pay again. |
| Waiting for Circle | Nothing. The burn is recorded and is checked again whenever the page is open or the schedule runs. |
| Circle couldn't deliver | `pnpm verify:finish-mint --burn <base hash>`, then add `--send`. Each transfer can only be delivered once. |
| Card order stuck on "Being created" | Press **Check status**. It repeats the same idempotency key, so it can't order twice. |
| Server won't start | The error lists every setting to fix. |

## How it's put together

- `src/domain` money, splits, quotes, statuses and the example. Pure, integer-only arithmetic.
- `src/providers` Base, Circle, Solana and Vibed adapters. No database access.
- `src/server` sessions, invitations, consent, payouts, reconciliation, cards, webhooks, activity counts.
- `src/app`, `src/components` routes and screens.
- `supabase/migrations` schema and row level security.
- `tests/support` the local stand-ins.

Judging? Start with [docs/JUDGE.md](docs/JUDGE.md). [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) has the provider details, and [BUILD_STATUS.md](BUILD_STATUS.md) says what has and hasn't been verified.

The typeface is Geologica, under the SIL Open Font License. `src/components/logo.tsx` holds the logo as vectors.
