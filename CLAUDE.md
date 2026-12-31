# Spendable

Harry's entry for the Vibed Hackathon, "Bring Users to Solana" track. A lead pays a team once in USDC on Base; each person stays on Base or chooses Solana, and can put some of it on a Vibed virtual card. The live link must be on https://vibed.cards/hackathon by 7 January 2027, end of day UTC.

Live: https://spendable-ten.vercel.app (guided example, plus the invited pilot on test networks). Pushing to `main` deploys it.

## Start here

1. `BUILD_STATUS.md`: what works, what has never run for real, and the open items.
2. `docs/PILOT_SETUP.md`: steps 1 to 7 are done and `/api/diagnostics` is clean. Steps 8 and 9 (Vibed) are left.
3. `docs/TESTNET_RUNBOOK.md`: the first real test payment. This is the next job, through the app.

## Where things stand, 31 December 2026

- The guided example is finished and live.
- The pilot is switched on for the live site, approved by Harry on 31 December. `/api/health` says payouts true, cards false. Test networks only.
- The Supabase project "Spendable" (`btjxmyoomxkxpfgpbjck`, US East) has all four migrations and one staff tester, Harry.
- On Vercel, Production has `SPENDABLE_MODE=integration`, `APP_ORIGIN`, the database, Supabase and cron settings. Preview and Development stay on `demo`. No Vibed settings yet. To stop the pilot, set Production back to `demo` and redeploy.
- The hackathon application is in. The live link still needs adding by 7 January.
- Never run against the real services: a Base Sepolia payment, delivery to Solana devnet, a Vibed sandbox order or webhook. They pass on local stand-ins only.
- Questions for the organisers: does plain USDC meet the token rule, and does Vibed's sandbox count as using Vibed?

## Rules from Harry

- Real money and mainnet stay off until he explicitly approves them. Test networks and `vbd_test_` keys only.
- Never ask for a password, key or seed phrase in chat, and never print one. He types secrets into `.env.local` or the provider's own site himself.
- Never invent transactions, users, partners or test results. Anything not run for real is "unverified".
- Ask before submitting the entry, messaging anyone, spending, signing, launching a token, or turning the pilot on for the live site (`SPENDABLE_MODE=integration` on Vercel).
- Improve what's here; don't rebuild it.

## Working on it

- Node 22+, pnpm 10.28. `pnpm install`, then `pnpm dev`. The example needs no settings.
- `pnpm check` runs lint, types, tests, build and browser tests. Run `pnpm exec playwright install chromium` once first.
- `pnpm local` runs the whole pilot against local stand-ins, with no accounts needed.
- `pnpm verify:config` reports each setting and service as set, missing or wrong, never its value.
- A database change needs a new file in `supabase/migrations`, its undo in `supabase/down`, and `SCHEMA_VERSION` raised. Never run `supabase/local/00_auth_shim.sql` on Supabase.
- Interface words: "virtual card", plain English, sentence case. Payment copy comes only from `src/domain/progress.ts`.
- Keep `BUILD_STATUS.md` current.
