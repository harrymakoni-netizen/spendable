# Pilot setup

What's set today, what's missing, and the exact order to switch the pilot on. No values are shown here, and none should ever go into a chat.

## What was checked on 31 December 2026

| Item | Found | How |
|---|---|---|
| Vercel settings | Only `SPENDABLE_MODE=demo` and `APP_ORIGIN`. Nothing else is set | Listed names on the project |
| Supabase project for Spendable | **Created 31 December**, US East, free plan. Not connected to the site yet | Listed projects |
| Database version | 4, which is what the code needs. Tables, indexes, constraints and access rules match the tested local copy | Compared fingerprints of both |
| Signed-out access | None: no table, function or sequence. Supabase opens new functions by default, which its security check caught and migration 4 closes | Supabase security check, plus a test |
| Sign-in | Not configured. It uses email codes, so there are **no redirect addresses to register** | `src/server/auth.ts` |
| Vibed sandbox key and webhook | Not set | Vercel settings |
| Network addresses (RPC) | Not set, so the public ones would be used. They're rate limited | Vercel settings |
| Circle's sandbox | Needs no key. It answered with live fees | Read once with a web tool, not by the app |

So "This site runs the example only" isn't an error. The code is there and the settings aren't.

**Update, later on 31 December:** `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `CRON_SECRET` are saved in Vercel, Production only and hidden. `SPENDABLE_MODE` is `integration` for Production and `demo` for previews. The live site reaches the database. The email sender and both templates are saved but not tried yet.

## Every setting

"Redeploy" means Vercel only picks up a change after a new deployment. All of them are **server only**: none may be renamed to start with `NEXT_PUBLIC_`.

| Name | Where it comes from | Needed for | Environment | Redeploy |
|---|---|---|---|---|
| `SPENDABLE_MODE` | You choose: `demo` or `integration` | Everything | Production, Preview | Yes |
| `APP_ORIGIN` | The site's exact address, `https://`, no final slash | Private links, sign-in, request checks | Production | Yes |
| `DATABASE_URL` | Supabase > Connect > Transaction pooler | Payouts | Production | Yes |
| `SUPABASE_URL` | Supabase > Project settings > Data API | Payouts | Production | Yes |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase > Project settings > API keys > Publishable | Payouts | Production | Yes |
| `CRON_SECRET` | Make one: `openssl rand -hex 32` | Checking unfinished payments when nobody has the page open | Production | Yes |
| `VIBED_API_KEY` | Vibed developer dashboard > sandbox key, `vbd_test_…` | Cards only | Production | Yes |
| `VIBED_WEBHOOK_SECRET` | Vibed developer dashboard > Webhooks | Cards only | Production | Yes |
| `BASE_SEPOLIA_RPC_URL` | Any provider, Base Sepolia endpoint | Optional, recommended | Production | Yes |
| `SOLANA_DEVNET_RPC_URL` | Any provider, Solana devnet endpoint | Optional, recommended | Production | Yes |
| `CCTP_SPEED` | `fast` (default) or `standard` | Optional | Production | Yes |
| `PROVIDER_STACK` | Leave unset | Local testing only. Refused on Vercel when `local` | Local | |
| `AUTH_PROVIDER` | Leave unset | Local testing only. Refused on Vercel when `local` | Local | |
| `CIRCLE_IRIS_URL` | Leave unset | Local testing only | Local | |
| `VIBED_BASE_URL` | Leave unset | Local testing only | Local | |
| `VERCEL_ENV` | Set by Vercel | Refusing local stand-ins in a deployment | All | |

Payouts work without the two Vibed settings. Card controls switch off and say so.

## Check it safely

| What | How | Shows |
|---|---|---|
| Every setting and service, one by one | `pnpm verify:config` | Set, missing or wrong for each. Never a value |
| The same, on the deployed site | Sign in as staff, open `/api/diagnostics` | The same report. Everyone else gets "not found" |
| What visitors can use | `/api/health` | `features.payouts` and `features.cards`, true or false |

`verify:config` checks the chain numbers, that USDC and Circle's contract exist at the expected addresses, the database version, row level security, Supabase's email sign-in switch, Vibed's key, whether Vibed has ever delivered a webhook, and whether the deployed site is really running in the mode you set.

## Your checklist, in order

Steps 1 to 7 switch on payouts. Steps 8 and 9 add cards.

**Typing secrets only into Vercel and Supabase?** Skip step 2 and put the same settings straight into Vercel, Production only, marked Sensitive. Leave `SPENDABLE_MODE` on `demo` until step 6. `/api/diagnostics` then replaces `pnpm verify:config`. `.env.local` is needed later only for the command-line payment checks.

1. **Create a Supabase project** used only for this pilot. *Done, with all four migrations applied.*
2. Copy `.env.example` to `.env.local`, then fill in `SPENDABLE_MODE=integration`, `APP_ORIGIN`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `CRON_SECRET`.
3. In Supabase, open **Authentication > Emails > SMTP settings** and add your own sender. This comes first: free projects made since June 2026 can't edit email templates without one, and the built-in sender only reaches members of your Supabase team. Gmail works with an app password and no domain: host `smtp.gmail.com`, port `465`.
4. In **Authentication > Emails**, put `{{ .Token }}` in both the *Magic link* and *Confirm sign up* templates and take out the link, so people get a code. Codes of 6 to 10 digits are accepted.
5. Run `pnpm db:migrate` (it should say it’s already up to date), then `pnpm pilot:access add <your email> --staff`, then `pnpm verify:config`. Fix anything marked WRONG or FAILED.
6. Add the same settings to Vercel (Production) and redeploy.
7. Open `/api/health`. `features.payouts` should be `true`. Then sign in on `/paydays/new` with your own email.
8. In Vibed's developer dashboard, create a **sandbox** key. Add `VIBED_API_KEY`, then set the webhook to `https://<your address>/api/webhooks/vibed`, add `VIBED_WEBHOOK_SECRET`, and redeploy.
9. Press **Send test event** in Vibed's dashboard. `pnpm verify:config` should then show a time next to "Vibed webhook, received from Vibed".

After that, follow [TESTNET_RUNBOOK.md](TESTNET_RUNBOOK.md) for the first real test payment.

## Undoing a database change

Each new migration has a matching file in `supabase/down/`. Put the previous version of the app back first, then run that file.
