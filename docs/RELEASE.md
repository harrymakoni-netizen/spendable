# Release

## Verdict, 31 December 2026

| Part | Ready? | Why |
|---|---|---|
| Demo | **Yes** | Works with no settings. Tested on phone and desktop |
| Pilot | **No** | The code passes every local check, but it has never run against the real test networks, Supabase or Vibed |
| Submission | **Not yet competitive** | The rules ask for a live product with real users. A demo alone answers neither |

**Blockers, most important first**

1. No real Base Sepolia to Solana devnet payment by Spendable. See TESTNET_RUNBOOK.md.
2. No real Vibed sandbox order or webhook. See INTEGRATIONS.md, "Prove it".
3. The hosted database isn't connected and sign-in isn't set up, so nobody else can use it. See PILOT_SETUP.md.

Mainnet isn't supported, on purpose. It would need new addresses, a security review, legal advice and Vibed's approval.

## Before every release

```bash
pnpm install --frozen-lockfile
pnpm check                 # lint, types, unit, integration, build, browser tests
pnpm audit --prod
```

## Environment

Every setting, where it comes from and how to check it is in [PILOT_SETUP.md](PILOT_SETUP.md). The demo needs none, but set `SPENDABLE_MODE=demo` and `APP_ORIGIN` so the phone code points at the right address.

## Migrations

1. Back up first: Supabase > Database > Backups.
2. `pnpm db:migrate`. It runs each file in `supabase/migrations` once, in order.
3. `pnpm verify:config` should say the database version is right. If the database is behind the code, the site closes payouts instead of guessing.
4. To undo the newest one, put the previous version of the app back, then run the matching file in `supabase/down/`.

Never run `supabase/local/00_auth_shim.sql` on Supabase.

## Preview, then production, on Vercel

Pushing to `main` publishes the live site straight away. So:

1. Push a branch instead. Vercel builds a preview with its own address.
2. Previews have `SPENDABLE_MODE=demo`, so they can't touch the pilot's data. Keep it that way.
3. Check the preview with the list below, then merge to `main`.

## After it's live

- [ ] `/api/health` shows the mode you meant, `"mainnet":false`, and `features` as expected
- [ ] `/` shows "One payday. Everyone chooses." and *Try a payday* without scrolling, on a phone
- [ ] `/demo`: play it through. The result says 2 of 3, and 1,198.00
- [ ] Scan the code on `/demo` with a phone. It opens the example
- [ ] `/impact` and `/verify` say "Pilot not connected" in demo mode, with no zeros
- [ ] `/paydays/new` and a made-up `/claim/…` link explain themselves and lead to the demo
- [ ] Pilot only: signed in as staff, `/api/diagnostics` has nothing marked `wrong` or `failed`
- [ ] Pilot only: open a claim link in a chat app. The preview shows no names or amounts, and the link still works

Unfinished payments are checked while the lead's or recipient's page is open. `vercel.json` also runs a daily check. For more often, change the schedule on a paid plan, or call `/api/cron/reconcile` from any scheduler with `Authorization: Bearer <CRON_SECRET>`.

## Who can do what

| Person | Can read | Can change |
|---|---|---|
| Lead (on the tester list) | Their own paydays, statuses, chosen networks and verified addresses | Their own paydays, until a payment starts |
| Recipient (invited email) | Their own payment and card | Their own choice, until the lead starts paying |
| Anyone else | The home page, example and activity totals | Nothing |

Leads can't see cards. There's no policy that would let them.

Private links appear in the address once, so your host's request logs may hold them. A link is no use without the invited person's email, expires in seven days and stops working when replaced.

## Roll back

- **Bad release:** in Vercel, open the previous deployment and choose Promote to Production. If it came with a migration, undo that too.
- **Stop the pilot now:** set `SPENDABLE_MODE=demo` and redeploy. Payments already sent keep moving on their own networks, and are picked up when you switch back.
- **Leaked key:** revoke it at the provider, replace it in Vercel, redeploy.
