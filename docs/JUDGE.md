# For judges

**Live:** https://spendable-ten.vercel.app · **Code:** https://github.com/harrymakoni-netizen/spendable

## In 60 seconds

Open `/demo`. No wallet, email or sign-up. On a phone, one button at the bottom always does the next right thing.

1. **You're Maya.** She's owed 360 USDC. Choose Solana, then $100 for a virtual card. You see every cost: 14.95 in all this time, 4.90 next time.
2. **You're the team lead.** Press *Pay all three*. One payment on Base splits, and each share goes where that person asked.
3. **You're Maya again.** 359.00 arrives. Put $100 on the card, spend $12.50, freeze it, try again. It's declined, and $87.50 stays.
4. **The result.** 2 of 3 chose Solana. The client did nothing differently, and the lead never saw a word about Maya's card.

**Then try to break it.** Raise the delivery fee after Maya agrees. Her payment stops at 358.00 because she agreed to 359.00, everyone else can still be paid, and you need her yes again.

Measured in an automated phone browser: 9 presses after choosing, 30.5 seconds with a 3-second pause before each.

## Two-minute technical walk

1. **Consent is a number, not a click.** Each person agrees to the least they'll receive, for one exact revision of the payment. A lower quote, a new wallet or a changed amount clears it. `src/server/claims.ts`, `src/server/payouts.ts`
2. **It can't pay twice.** The exact call is saved before the wallet opens. One attempt per person can hold funds, enforced by a database index. If a wallet goes silent, we look for the payment on Base before anything else is allowed.
3. **Solana, without needing SOL.** USDC is burned on Base and Circle's Forwarding Service delivers it, opening the recipient's USDC account if they've never had one. "Received" means we found it final, in the right account, for the exact amount. `src/providers/`
4. **Then Vibed.** Live prices, one order per person, one idempotency key for its whole life, signed webhooks checked on the raw bytes, and state always read back from Vibed. Sandbox keys only.
5. **Honest numbers.** `/impact` hides small groups, even from subtraction, and shows "Pilot not connected" instead of a made-up zero. `/verify` keeps public test payments apart from sandbox simulation.

## What's proven, and how

Labels: **local simulation**, **verified testnet**, **verified Vibed sandbox**, **unverified**.

| Claim | Status | Evidence |
|---|---|---|
| Anyone can play a whole payday with no wallet | Live, simulated numbers | `/demo`, `tests/e2e/demo.spec.ts` |
| A lead can't reach a teammate's card | Local simulation | `tests/db/access.test.ts`, "a lead and somebody else's card" |
| A higher fee stops the payment until they agree again | Local simulation | `tests/e2e/journeys.spec.ts`, `tests/db/payouts.test.ts` |
| No payment is sent twice | Local simulation, on a real local EVM | `tests/db/payouts.test.ts`, "never paying twice" |
| Our contract address, call, delivery hook and message decoding match Circle's | Checked against real, public Base Sepolia transfers made by others | `tests/unit/circle-live.test.ts` |
| Base Sepolia to Solana devnet, made by Spendable | **Unverified** | Runs with `docs/TESTNET_RUNBOOK.md`. Add both explorer links here |
| Vibed sandbox order, payment, card readback, freeze, second load | **Unverified** | Runs with `pnpm verify:card --order`. Add the redacted file from `evidence/` here |
| A webhook sent by Vibed | **Unverified** | Our own signed fixture passes. Vibed's hasn't been received |
| Real users | **None yet** | `/impact` |
| Real money | Not possible in this version | `src/config/networks.ts` has no mainnet addresses |

## Submission paragraph

Uses only what's true today:

> A small team gets paid once, in USDC on Base. With Spendable, each person privately chooses to stay on Base or receive on Solana, sees every cost first, and agrees to the least they'll accept. If fees move past that, their payment waits for them and nobody else's does. People paid on Solana can put some of it on a reusable Vibed virtual card, and the person paying them never sees it. Play a full payday at /demo in about a minute, with no wallet. The live flow is built for Base Sepolia, Solana devnet and Vibed's sandbox.

**Add only after it has happened:** "It has moved test USDC from Base Sepolia to Solana devnet" (with both links), "and completed a Vibed sandbox card order."

## Not settled: the token rule

`/solana-hackathon` says every project must be built on a Solana token, new or existing, and that the mint can be added later. `/hackathon` asks applicants to choose between launching one and bringing one, but never says it's required. Spendable is built on USDC and launches nothing. **Ask the organisers whether USDC on Solana counts**, and don't claim eligibility until they answer.
