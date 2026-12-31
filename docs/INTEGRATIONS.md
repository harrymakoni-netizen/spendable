# Integrations

All addresses, formats and endpoints below were read from official sources on **31 December 2026**. Spendable hasn't made a real payment or card order yet: this workspace can't reach these services. See BUILD_STATUS.md.

**What was checked against live data:** the TokenMessengerV2 contract on Base Sepolia is the one configured here and is in daily use. Its real burn events, a completed forwarded transfer's call data and hook, and Circle's sandbox replies for that transfer and for this route's fee all decode with our code (`tests/fixtures/circle-sandbox.json`). They're other people's test transfers, and none of them went to Solana.

## Base Sepolia to Solana devnet (Circle CCTP V2)

| Item | Value | Source |
|---|---|---|
| Base Sepolia chain ID / CCTP domain | 84532 / 6 | [Supported blockchains](https://developers.circle.com/crosschain-transfers/supported-blockchains) |
| Solana devnet CCTP domain | 5 | same |
| USDC, Base Sepolia | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | [USDC addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses) |
| USDC, Solana devnet | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | same |
| TokenMessengerV2, Base Sepolia | `0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA` | [Contract addresses](https://developers.circle.com/cctp/references/contract-addresses) |
| TokenMessengerMinterV2, Solana | `CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe` | [Solana programs](https://developers.circle.com/cctp/references/solana-programs) |
| MessageTransmitterV2, Solana | `CCTPV2Sm4AdWt5296sk4P66VBZ7bEhcARwFaaS9YPbeC` | same |
| API | `https://iris-api-sandbox.circle.com` | [Forwarding how-to](https://developers.circle.com/cctp/howtos/transfer-usdc-with-forwarding-service) |

### Route

Circle's [Forwarding Service](https://developers.circle.com/cctp/concepts/forwarding-service) supports Solana as a destination and can open the recipient's USDC account. So **neither person needs SOL**, and we use it.

1. `GET /v2/burn/USDC/fees/6/5?forward=true`, adding `&includeRecipientSetup=true` when the wallet has no USDC account. Fee limit = `forwardFee.med` + protocol fee for the chosen speed.
2. The lead approves the exact total of the Solana payments, then signs one `depositForBurnWithHook` for each person.
   - `mintRecipient` is the person's USDC **account**, never the wallet address.
   - `destinationCaller` is zero, so anyone can finish a delivery.
   - `hookData` is the 32-byte `cctp-forward` frame, or the 65-byte frame with flag 1 and the wallet when an account must be opened.
3. We check the `DepositForBurn` event ourselves: token, sender, amount, recipient, domain, fee limit, speed and hook.
4. `GET /v2/messages/6?transactionHash=…` gives the attested message. We decode it and compare every field again.
5. We check the Solana transaction: finalised, no error, uses the nonce account for **this** message, and raises this person's USDC by exactly `amount − feeExecuted`.

The [message reference](https://developers.circle.com/api-reference/cctp/all/get-messages-v2) shows `forwardState` as `PENDING` or `COMPLETE`. Circle's SDK also handles `CONFIRMED` and `FAILED`. While it's `PENDING`, `forwardTxHash` can name a transaction that later gets replaced, so we prefer `destinationMintTxHash`, then look up the transfer's one-time nonce account on Solana. If a named delivery doesn't appear after a few checks, we ask Circle again. `delayReason` is shown to the lead in plain words.

The manual fallback (`scripts/finish-mint.ts`) follows the account order in `receive_message.rs` and `handle_receive_finalized_message.rs` in [circlefin/solana-cctp-contracts](https://github.com/circlefin/solana-cctp-contracts). It simulates before it sends.

### Why a payment can't be sent twice

- The exact call is stored **before** the wallet opens.
- A unique index allows one attempt per person that might hold funds.
- A hash from the browser is only a hint. If none arrives, we search Base for the exact payment.
- One on-chain event can settle one payment, once.
- Closing an attempt needs no pending wallet transaction and no match on Base. We look again before any new attempt, in case the old one landed late.

Remaining risk: a transaction the lead abandoned could reach Base *after* a replacement was signed. It needs a wallet that broadcasts more than a minute late and an RPC that can't see it pending.

## Vibed Cards API

Sources: [docs](https://vibed.cards/developers/docs), [OpenAPI](https://vibed.cards/openapi.json).

| Use | Call |
|---|---|
| Prices | `GET /api/v1/pricing` (no key) |
| New online card with first load | `POST /api/v1/payments` `{type:"card", card_type:"online", amount_usd, client_ref}` |
| Load an existing card | `POST /api/v1/payments` `{type:"topup", card_id, amount_usd, client_ref}` |
| Status | `GET /api/v1/payments/{id}` |
| Card and purchases | `GET /api/v1/cards/{id}`, `GET /api/v1/cards/{id}/transactions` |
| Freeze | `POST /api/v1/cards/{id}/freeze`, `/unfreeze` |
| Sandbox only | `POST /api/v1/sandbox/payments/{id}/pay`, `/sandbox/cards/{id}/transactions`, `/sandbox/cards/{id}/activate` |

- **Idempotency** is documented for POSTs with `Idempotency-Key`. Each order keeps one key for life. `pnpm verify:card --order` checks that repeating it returns the same order.
- **Sandbox only.** The key must start with `vbd_test_`, and any payment or card reply without `livemode: false` is refused.
- **Never requested:** `?reveal=true`, one-time codes, wallet codes. The database holds the last four digits and balance.
- **Webhooks:** `X-Vibed-Signature` is hex HMAC-SHA256 of the raw body. We check it before parsing, save identifiers only, then read the current state from Vibed. Event order doesn't matter.

### Open questions for Vibed

1. The docs don't say outright that **online** cards work in the sandbox. `verify:card --order` answers this.
2. The sandbox endpoints are in the docs but not in the OpenAPI file.
3. No webhook retry policy is published, so we also check open orders on a schedule.
4. Customer refunds aren't described, so the app never promises one.

## Sign-in (Supabase)

Supabase sends and checks email codes. After that the server keeps its own session and reads data as that person, so Postgres row security applies to every read. Changes go through the server only. The service-role key isn't used.
