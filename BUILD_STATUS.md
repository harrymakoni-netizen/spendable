# Build status

Updated 31 December 2026. Submission closes 7 January 2027, end of day UTC.

## Summary

The example, live payout flow, card flow and activity page are built and pass their tests on one computer. **Nothing has been checked against a real external provider yet.** The build workspace couldn't reach Base, Solana, Circle or Vibed, and no keys or test funds were available.

## Evidence

States: implemented locally, provider verified, blocked, deferred.

| Date | Milestone | State | Evidence |
|---|---|---|---|
| 31 Dec | Integer money, splits and the brief's 360 USDC fixture | Implemented locally | `tests/unit/money.test.ts` |
| 31 Dec | Guided example: mixed, all Base, all Solana, paying early, failure, second payday, reset | Implemented locally | `tests/unit/demo.test.ts`, `tests/e2e/demo.spec.ts`, phone and desktop |
| 31 Dec | Schema and row level security on every table | Implemented locally | `tests/db/access.test.ts` on real Postgres |
| 31 Dec | Private links, email codes, wallet proofs, agreement | Implemented locally | `tests/db/access.test.ts`, `tests/e2e/live.spec.ts` with real secp256k1 and ed25519 signatures |
| 31 Dec | Three-person mixed payday, partial failure, crash recovery, no double payment | Implemented locally | `tests/db/payouts.test.ts` on a local EVM with stand-in contracts; Circle and Solana are stand-ins |
| 31 Dec | Card orders, freeze, signed webhooks | Implemented locally | `tests/db/cards.test.ts` against a stand-in built from Vibed's docs |
| 31 Dec | Local signed webhook over HTTP: accepted, duplicate, refused | Implemented locally | Run with `curl` against `pnpm local`: 200, 200 duplicate, 401 |
| 31 Dec | Layout at 360, 390, 768 and 1440px, WCAG 2.2 AA automated checks | Implemented locally | `inspect()` in `tests/e2e/helpers.ts`; screenshots reviewed by eye |
| 31 Dec | Fresh clone, no secrets | Implemented locally | `pnpm install --frozen-lockfile`, `pnpm check`, exit 0 |
| 31 Dec | Demo-only site on Vercel | Provider verified | https://spendable-ten.vercel.app, opened signed out. Example played from choice to result, `/api/health` says `demo` and `mainnet: false` |
| | Base Sepolia to Solana devnet payment | **Blocked** | Needs test funds and a throwaway key: `pnpm verify:route` |
| | Base Sepolia control payment | **Blocked** | Same: `pnpm verify:route --network base` |
| | Vibed sandbox order | **Blocked** | Needs a `vbd_test_` key: `pnpm verify:card --order` |
| | Real Vibed webhook | **Blocked** | Needs a public address and the webhook secret |
| | Supabase email codes and hosted database | **Blocked** | Needs a Supabase project |
| | Manual delivery (`verify:finish-mint`) | **Blocked** | Account order is unit tested against Circle's source. Never run on devnet |
| | Real wallets: MetaMask, Phantom, Solflare | **Blocked** | Tested with injected test wallets only |
| | Embedded wallet for people without one | Deferred | They're sent to Phantom or Solflare, with their choice saved |
| | Savings and bill labels | Deferred | The brief makes these optional |
| | Mainnet | Deferred | Not available in this build |

## Last full run

`pnpm check` on the final code: lint and types clean, 131 unit and integration tests passed, production build passed, 25 browser tests passed. One browser test is skipped on the phone project because the desktop project covers all four sizes. `pnpm audit --prod`: no known vulnerabilities.

## Decisions

- **Circle's Forwarding Service** delivers to Solana and opens the USDC account, so recipients need no SOL. No second bridge was added.
- **Fast transfer** by default. `CCTP_SPEED=standard` switches it.
- **Fee limit:** people agree to the least they'll receive, which is the live fee plus a quarter, rounded up to a cent. Above that, consent is cleared and they're asked again.
- **People who are ready can be paid first.** Locking is per person, so one undecided teammate doesn't hold up the rest.
- **The server keeps its own session** after Supabase checks the code, so row security behaves the same locally and hosted.
- **viem and the Wallet Standard directly,** without wagmi or a wallet modal.
- **Small groups hidden:** counts of one to four show as "Fewer than 5".
- **Visual identity rebuilt from the supplied logo.** This replaces the ivory and serif direction in the original brief, at Harry's request. White, the logo's deep green (#0B2F24) and lime (#8FCD48), Geologica throughout, and one signature shape: the payday bar, cut at the slant of the S.
- **The example shows both sides at once.** Maya's phone and the lead's screen react to each other. It replaced a five-step wizard.

## Problems found by testing and fixed

- The example's card step showed 255.10 left in the wallet after buying a new card. The right figure is 245.05.
- Every non-dynamic API route crashed in a production build, because Next passes no `params` there.
- An abandoned payment that landed late could have been followed by a second one. The app now looks again before building another.
- Returning to the payments list bounced people straight back into one payment.

## Next steps, in order

1. Apply to the hackathon if you haven't. Applications close **31 December**.
2. Add https://spendable-ten.vercel.app to the hackathon submission. The demo is live, and pushes to `main` redeploy it.
3. Get test USDC and Base Sepolia ETH into a throwaway wallet, set `VERIFY_BASE_SEPOLIA_KEY`, and run `pnpm verify:config`.
4. `pnpm verify:route --to <base wallet> --network base --amount 1 --send`
5. `pnpm verify:route --to <solana wallet> --amount 5 --send`
6. Add `VIBED_API_KEY` and run `pnpm verify:card --order`
7. Set up Supabase and run a full payday with two accounts of your own (docs/RELEASE.md, option B).
8. Update this table from the files in `evidence/`, then record the demo.
