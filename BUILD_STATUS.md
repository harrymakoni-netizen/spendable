# Build status

Updated 31 December 2026. Submission closes 7 January 2027, end of day UTC.

**Resume here:** all seven prompts in `Spendable_Claude_Improvements.md` are done as far as they can go without credentials. The first unfinished acceptance check is the real transfer in `docs/TESTNET_RUNBOOK.md`.

## Labels

- **local simulation**: ran against stand-ins on one computer, or uses made-up numbers.
- **checked against live data**: our code read real replies from the provider, but Spendable didn't make the transaction.
- **verified testnet** and **verified Vibed sandbox**: Spendable did it for real, with evidence saved. **Nothing has these labels yet.**
- **unverified**: built, never run against the real service.

## Verdict

| Part | Verdict |
|---|---|
| Demo | **Released** 31 December |
| Pilot | **Switched on** 31 December, test networks only. The live site reaches its database. Sign-in works. A real test payment and cards are still unverified |
| Submission | Not competitive until a real person can use it. The rules ask for a live product, "not a demo" |

## Evidence

| What | Label | Where |
|---|---|---|
| Guided example: every state, fee change, failure, lost contact, restart, second payday | local simulation | `tests/unit/demo.test.ts`, `tests/e2e/demo.spec.ts`, `demo-trust.spec.ts` |
| Lead, two recipients on different networks, an unrelated lead, in separate browser sessions | local simulation | `tests/e2e/live.spec.ts`, `journeys.spec.ts` |
| Expired and replaced links, fee re-approval, refresh while pending, duplicate webhook | local simulation | `tests/e2e/journeys.spec.ts` |
| Payouts, recovery, no double payment, replaced deliveries | local simulation, real local EVM | `tests/db/payouts.test.ts` |
| Card orders, quotas, ownership, declines, webhooks | local simulation | `tests/db/cards.test.ts` |
| Activity figures can't be inflated or unpicked | local simulation | `tests/db/impact.test.ts`, `tests/unit/suppress.test.ts` |
| Circle's contract, burn event, call, hook, message and fee formats | checked against live data | `tests/unit/circle-live.test.ts`, `tests/fixtures/circle-sandbox.json` |
| Vibed's endpoints and reply shapes | read from its docs and OpenAPI file | `docs/INTEGRATIONS.md` |
| Live demo at https://spendable-ten.vercel.app | live, simulated numbers | The version before the review, played signed out on 31 December: choice, fee raised to 2.00 and put back, all three paid, 1,198.00 received. `/impact` and `/verify` say "Pilot not connected" |
| Base Sepolia control payment, Base to Solana devnet, manual delivery | unverified | `docs/TESTNET_RUNBOOK.md` |
| Vibed sandbox order, readback, freeze, webhook from Vibed | unverified | `docs/INTEGRATIONS.md`, "Prove it" |
| Hosted database | connected | `/api/health` on the live site says `payouts: true`, which needs the database to answer at the right version. One staff tester |
| Live site reaches Supabase, Base Sepolia, Solana devnet, Circle and Vibed's prices | works on the live site | 31 December: Harry's `/api/diagnostics` report. Database version 4, row level security on all 21 tables. Circle's live fee for 360 USDC was 0.122041, or 0.166734 when it opens the USDC account. Only the Vibed key and webhook are missing |
| Supabase sign-in | **works on the live site** | 31 December: Harry signed in with an emailed code. The database shows one confirmed user and one session. The returning-user email (*Magic link*) has not been tried |
| MetaMask, Phantom, Solflare | unverified | Only injected test wallets have been used |

## Last full run

`pnpm check`: every part passed after the review below, with the parts run side by side. Lint and types clean, 181 unit and integration tests passed, production build passed, 46 browser tests passed. The clean clone with no settings was last tried before the review. Three browser tests were **skipped on purpose**: the phone run skips the all-sizes pass and the QR code test, and the desktop run skips the phone-button test. `pnpm audit --prod`: no known vulnerabilities. `SPENDABLE_MODE=production` refuses to serve.

## Sprint log, 31 December 2026

**Prompt 1, demo trust.** Reproduced all four findings first: four regression tests failed on the old code. Every message now comes from one payment stage (`src/domain/progress.ts`), shared by the example and the live claim page. The sender's screen is given a restricted `LeadView` that doesn't change by a byte whatever Maya does with her card. A wrong message was also fixed: running out of balance used to say "the card is frozen". A payment already sent now survives a refresh, where the old example forgot it.

**Prompt 2, pilot.** The code existed and the settings didn't: Vercel has only `SPENDABLE_MODE` and `APP_ORIGIN`, and there's no Supabase project for Spendable. Added a capability check, a setup report that tests each setting separately, a pilot page, reversible migrations, and tests with an unrelated account. Payouts run with cards off.

**Prompt 3, transfer.** Compared our code with real public transfers. Found and fixed a weakness: Circle can name a pending delivery that's later replaced, and the tracker would have waited on it forever. Explorer links now appear only for transactions we checked ourselves. Before, a hash reported by the browser was linked straight away. *Blocked:* the real transfers, which need Harry's wallet and test funds.

**Prompt 4, Vibed.** Live or unmarked events are refused, replies about another order change nothing, ordering stops before Vibed's own limits, and a decline we asked for is never shown as one Vibed decided. Evidence files say "local simulation" unless they came from the real sandbox. *Blocked:* the real order, which needs a `vbd_test_` key.

**Prompt 5, judges.** New headline, a payment that pours into three, one clear button on phones, the fee challenge and a QR code. Measured: 9 presses after choosing, 30.5 seconds with a 3-second pause before each, in an automated phone browser. Before and after images are in `docs/screenshots/`. Checked at 360, 390, 768 and 1440px, plus 1024, 1200 and 1920.

**Prompt 6, evidence.** "Pilot not connected" replaces zeros nobody counted. Figures are also hidden when subtracting them would reveal a small group. Card orders only count after a verified Solana payment. `/verify` shows only staff accounts that agreed, on both sides.

**Prompt 7, release.** Three journeys: the anonymous demo passes. The mixed-network payout and the sandbox card order pass on local stand-ins and stop at the real services.

**Review against both original briefs.** Everything was read against `SPENDABLE_CLAUDE_CODE.md` and `Spendable_Claude_Improvements.md`. Live since 31 December: the new version is serving. It has not been played through by hand on the live address.

- *Consent.* A payment prepared in one tab could still be opened and signed after another tab had sent the person back to agree again. It's now refused. A slow price check also can't unlock a payment whose wallet has already opened. Both have tests that failed on the old code.
- *Stuck fee step.* When the fee rose, a recipient's open page kept offering the old amount, and every yes was refused until they refreshed. It now gets the new price by itself.
- *Honest messages.* If our server can't be reached just after a payment is sent, the page used to say "Nothing was changed". It now says the payment was sent and not to pay again.
- *Smaller gaps.* Sign-in can send a new code. Cancelling a link asks first. Exact amounts can be read on phones before rounding is confirmed. "Try another split" is at the end of the example.
- *Look.* The warm ivory ground the first brief asked for, with white kept for panels. Figures line up in columns. On the home page, no screen covers another's amounts. Compare in `docs/screenshots/review-*.png`.

## Decisions

- **Circle's Forwarding Service** delivers to Solana and opens the USDC account, so recipients need no SOL. No second bridge was added.
- **Fee limit:** people agree to the live fee plus a quarter, rounded up to a cent. Above that they're asked again. The example is stricter, so the effect is easy to see.
- **The example fee is 1.00 USDC, for easy sums.** Circle's sandbox quoted about 0.17 for 360 USDC on 31 December, including opening an account.
- **People who are ready can be paid first.**
- **A frozen card stays frozen** on the next payday. The old example quietly unfroze it.
- **Two phones aren't paired.** The QR code opens a separate example and says so.
- **viem and the Wallet Standard directly,** without wagmi or a wallet modal.

## Highest-priority items

1. **Make the first real transfers.** `docs/TESTNET_RUNBOOK.md`. Needs a throwaway wallet and faucet funds.
2. **Prove Vibed.** A sandbox key, then `pnpm verify:card --order` and a test event from their dashboard.

Also open: ask the organisers whether USDC meets the token rule.
