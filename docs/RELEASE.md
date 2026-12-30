# Release

**Launch blockers**

1. No real Base Sepolia to Solana devnet payment has been completed yet.
2. No real Vibed sandbox order or webhook has been completed yet.
3. Supabase email sign-in and the hosted database haven't been tried.
4. Mainnet isn't supported, on purpose. It would need new address configuration, a security review, legal advice and Vibed's approval for live use.

## Option A: put the demo online first

The demo needs no settings, so it's the safest first deployment.

1. Push this folder to a GitHub repository and import it in Vercel.
2. Set `SPENDABLE_MODE=demo` and `APP_ORIGIN=https://<your address>`. Deploy.
3. Open `/api/health`. It should say `"mode":"demo"` and `"mainnet":false`.

## Option B: the test-network pilot

### Supabase

1. Create a project used only for this pilot.
2. Copy the **transaction pooler** connection string into `DATABASE_URL`.
3. Copy the project URL and publishable key into `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The service-role key isn't needed.
4. In Authentication > Email templates, make **both** *Magic link* and *Confirm signup* include `{{ .Token }}`, so people get a code and not just a link.
5. Set up your own SMTP sender. Supabase's built-in one is limited and may only deliver to your project's members.
6. Run `pnpm db:migrate`, then `pnpm pilot:access add you@example.com --staff`.
7. In the dashboard's Security Advisor, confirm no table is missing row level security.

Never run `supabase/local/00_auth_shim.sql` on Supabase.

### Vibed

1. In the Vibed developer dashboard, create a **sandbox** key (`vbd_test_…`). Add it to Vercel as `VIBED_API_KEY`. Live keys stop the server.
2. Set the webhook to `https://<your address>/api/webhooks/vibed`, and add its secret as `VIBED_WEBHOOK_SECRET`.
3. Send a test ping, then check it arrived: `select type, processed_at from webhook_events order by received_at desc limit 1;`

### Test funds

- Test USDC on Base Sepolia: https://faucet.circle.com
- Base Sepolia ETH for gas: any Base Sepolia faucet.
- Use a wallet that has never held real money.

### Vercel

| Setting | Value |
|---|---|
| `SPENDABLE_MODE` | `integration` |
| `APP_ORIGIN` | The exact public address, with `https://` |
| `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | From Supabase |
| `VIBED_API_KEY`, `VIBED_WEBHOOK_SECRET` | From Vibed |
| `CRON_SECRET` | A long random string |
| `BASE_SEPOLIA_RPC_URL`, `SOLANA_DEVNET_RPC_URL` | Recommended: your own test endpoints. Public ones are rate limited |

Unfinished payments are checked while the lead's or recipient's page is open. `vercel.json` also runs a daily check, which suits every Vercel plan. For more often, change the schedule on a paid plan, or call `/api/cron/reconcile` every few minutes from any scheduler with `Authorization: Bearer <CRON_SECRET>`.

### Before inviting anyone

`pnpm verify:config`, then `pnpm verify:route --to <base wallet> --network base --amount 1 --send`, `pnpm verify:route --to <solana wallet> --amount 5 --send` and `pnpm verify:card --order`. Then run one full payday through the site with two accounts of your own.

## Who can do what

| Person | Can read | Can change |
|---|---|---|
| Lead (on the tester list) | Their own paydays, statuses, chosen networks and verified addresses | Their own paydays, until a payment starts |
| Recipient (invited email) | Their own payment and card | Their own choice, until the lead starts paying |
| Anyone else | The home page, example and activity totals | Nothing |

Leads can't see cards. There's no policy that would let them.

Private links appear in the address once, so your host's request logs may hold them. A link is no use without the invited person's email, expires in seven days and stops working when replaced.

## Roll back

- **Stop everything now:** set `SPENDABLE_MODE=demo` and redeploy. Payments already sent keep moving on their own networks and are picked up when you switch back.
- **Bad release:** promote the previous deployment in Vercel. Migrations here only add tables, so older code keeps working.
- **Leaked key:** revoke it at the provider, replace it in Vercel, redeploy.
