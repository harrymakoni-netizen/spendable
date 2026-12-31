# Spendable | Claude Code improvement prompts

For the existing Spendable repository · Vibed Hackathon · Bring Users to Solana

Save this file in the repository root. Paste the start command into Claude Code. Each numbered section also works as an individual assignment when paired with the shared instructions. The deployed site reviewed on 31 December 2026 was https://spendable-ten.vercel.app/. Recheck the current branch before assuming a defect still exists.

## Start command

```text
Read Spendable_Claude_Improvements.md in full. Follow its shared instructions and execute prompts 1–7 in order in the existing repository. Start by reproducing the reported issues. Implement, run and verify changes rather than returning a plan. Keep a short evidence log in BUILD_STATUS.md. If credentials or a human signature block a live check, finish all independent work and leave the exact verification steps. Do not claim provider verification from mocks. Begin now.
```

## Shared instructions for Claude Code

Act as Spendable’s senior engineer and product designer. Inspect repository instructions, git status, current implementation, tests, migrations, environment validation and deployment notes. Preserve existing work, the green Spendable logo, working demo and reusable components. Use the installed stack and package manager. Avoid a rewrite. Compare local behaviour against the reported public build. Distinguish missing configuration from missing code.

Work locally with isolated fixtures, test networks and authorised sandbox resources. Keep the anonymous demo free of wallet prompts and provider writes. Never request secret values in chat or show them in logs. Never use production keys, move real funds, sign for anyone, launch tokens, send invitations, change shared infrastructure or publish without my separate authorisation. Respect any existing stricter project safeguards. No mainnet functionality in this sprint.

After each prompt, record changed files, commands run, observed results, and any blocked checks. Use the labels “local simulation”, “verified testnet”, “verified Vibed sandbox” and “unverified” precisely. A successful build alone does not establish that an external integration worked. Keep implementing independent tasks if an external check is blocked. In a fresh session, resume from BUILD_STATUS.md.

## Prompt 1 — Fix the demo’s trust problems

```text
Reproduce the current /demo flow in a browser. Choose Solana for Maya, select $100, save, pay all three, fund the example card, spend $12.50 and freeze it. Add regression tests for the following findings before changing the relevant code.

1. During “Sending”, the recipient saw both “Your payment is on its way” and “Nothing has been sent yet.” Derive title, description, available actions and accessibility announcements from one state. Distinguish waiting for the sender, awaiting wallet signature, submitted, pending confirmation, received, failed and outcome unknown. Use “Nothing has been sent yet” only before submission. In the demo use simulation labels. Exercise transient states using a controlled clock or provider promises.
2. The team lead’s summary exposed Maya’s card load and fees. Remove card choices, funding, purchases, remaining wallet funds and card state from every sender-facing summary, server response, subscription, export and activity event. Keep the allocation, receiving network, delivery fee and payout status. In the demo, clearly identify the two viewpoints. The sender component must receive a restricted data model. Do not merely hide fields with CSS. Test that a lead cannot fetch another user’s card data in the pilot.
3. On the recipient screen distinguish original load, current card balance and wallet remainder. From a 360 USDC share with a 1 USDC delivery fee and a $100 load, $10.05 issue fee and $3.90 load fee, expect 245.05 USDC in the wallet. After a $12.50 purchase the card holds $87.50. A second purchase while frozen must leave balances unchanged and show a declined event. Reusing the card on a fresh identical payday must not charge issuance twice.
4. Use the existing “Make Leo’s payment fail” scenario. Retry Leo only. Confirm Tari and Maya are paid once, failed amounts do not appear in settled totals, and the final net team amount is 1,198 USDC if two participants choose Solana at 1 USDC each. Reset must clear pending timers and stale events.

Run the demo end to end on desktop and mobile. Preserve its no-login access.
```

## Prompt 2 — Make the pilot usable and remove dead ends

```text
The public /paydays/new says configuration is missing and /impact says only the guided example is enabled. Audit which pieces already exist. Produce a configuration matrix in docs/PILOT_SETUP.md listing exact variable names from the repo, source dashboard, server/public scope, applicable environment, whether a redeploy is required and a safe verification command. Never print key values. Check Supabase schema versions, sign-in redirects, RPC configuration, Vibed credentials, webhook registration and deploy-time flags individually. Do not guess which are absent from a generic error.

Implement a server-side capability check that reveals only safe feature availability to visitors. Keep detailed diagnostics local or admin-only. If only demo mode is available, make “Try a payday” the primary action and replace the inactive creation CTA with “How the pilot works”. Ensure navigation, direct links and empty states agree. Never simulate a successful real invitation. Enable independent testnet payout testing even if cards are unavailable, with card controls honestly disabled.

Complete the smallest real pilot. An authenticated lead creates a 1,200 USDC payout, adds up to five people and copies individual invitation links. Validate shares exactly in integer micro-USDC. Bind each single-use, expiring, revocable invite to its intended verified recipient. Link previews must not consume it. Verify wallet control through a scoped, expiring challenge. No sensitive invitation content before verification. Allow choices until the approved payout revision is locked. Display a recipient-approved minimum net amount. Reject a lower quote or changed destination until fresh consent is recorded.

Use reversible migrations, RLS, server-side role checks and isolated local test accounts. Test two recipients, a lead and an unrelated account in separate browser sessions. Prove invite expiry, replay prevention, access separation and race handling. Provide a single ordered checklist of the remaining dashboard actions I must perform, if any.
```

## Prompt 3 — Prove the Base-to-Solana transfer

```text
Prioritise one reliable native USDC route from Base Sepolia to Solana devnet. Check Circle’s current CCTP documentation, chain IDs, token addresses, program addresses, domains, fee rules and testnet support. Start at https://developers.circle.com/crosschain-transfers/supported-blockchains and https://developers.circle.com/crosschain-transfers/forwarding-service. Use supported SDKs. Do not hardcode balances or pretend a bridge is instant.

Implement one isolated transfer before expanding to a three-person distribution. Keep Base recipients on Base Sepolia using a normal test USDC transfer. For Solana verify the wallet owner, associated USDC token account, creation requirements, applicable gas, forwarding availability, quote expiry and minimum net. Use documented forwarding if available, otherwise provide a resumable attestation and destination mint flow with explicit fee payer approval. Do not hold private keys. Display exact amounts, fees, addresses and required authorisations before each user signature.

Give each recipient an independent durable payout record, locked revision and operation ID. Persist source transaction and event identity, attestation, destination signature and verified net amount. Server-side reconciliation must validate the correct networks, token, amount, owner, transaction success and finality. A submitted source transaction is not a received Solana payment. A timeout must trigger reconciliation, never a second burn. Handle reload, browser disconnect, stale quote, missing gas, partial failure and concurrent clicks. Preserve completed payments.

Add a receipt timeline with real testnet explorer links from verified IDs only. Keep confidential receipts private. Include a runbook for me to authorise a test transfer from my own test wallet. Test one Base control and two Solana recipients when possible. If blocked, provide repeatable commands and identify the last verified stage. Do not substitute a mocked result for that test.
```

## Prompt 4 — Make Vibed integration independently verifiable

```text
Inspect the existing card adapter against https://vibed.cards/developers/docs and https://vibed.cards/openapi.json. Keep the key server-only, require test credentials and reject live-mode results. Use separate local fixtures and authenticated sandbox adapters. Never send devnet tokens to a Vibed payment address or imply they funded the sandbox.

Implement the authenticated recipient flow after verified Solana receipt. Fetch current pricing, show the online virtual card issue fee, load fee, minimum, credit and wallet impact. Let the user decline a card. Obtain separate confirmation for the sandbox order. Use the documented payments endpoint for new cards and existing top-ups, simulate payment with the official sandbox endpoint, reconcile provider state and read back the masked card and balance. Demonstrate purchase simulation, transaction history and freeze/unfreeze. Keep mock declines distinct from provider-reported declines. Do not display full card numbers, security codes or OTPs.

Verify signed webhooks on the raw request body before parsing using the documented header and Node’s standard crypto library. Deduplicate event IDs and validate ownership. Handle pending, delayed, underpaid, expired, failed and duplicate events without double loads. Protect sandbox quotas, prevent anonymous orders and persist enough state to resume after refresh. Only show “Card funded” after confirmed provider success.

Test bad signatures, replay, out-of-order delivery, ambiguous outcomes, double clicks and a new card followed by reuse. Record redacted evidence of an actual test-key order, payment completion and card readback when possible. Mark a local signed fixture separately. If a public callback is unavailable, document exactly how to configure and validate it.
```

## Prompt 5 — Give judges a compelling 60-second experience

```text
Refine the existing visual system. Keep the forest-green wordmark, lime accents and graphic diagonal split motif. Replace the oversized homepage headline with “One payday. Everyone chooses.” Use this supporting line: “Pay your team in USDC from Base. Each person can stay on Base or choose Solana and put some of their pay on a virtual card.” Put “Try a payday” above the fold with “60-second example · No wallet needed”. Make the pilot status visible near the action. Do not hide fees or use preselection in genuine pilot decisions.

Turn the current three-person preview into a responsive, interactive distribution diagram. A single 1,200 USDC source feeds Tari, Maya and Leo. Change a destination and update the labels, exact fees and total immediately. Use brief purposeful motion once per change, support reduced motion, and show static labelled amounts to screen readers. Make the selected network unmistakable without relying on colour. Keep preview and guided-demo state consistent or explicitly mark a fresh scenario.

On desktop keep the recipient and sender views distinct. On phones guide the visitor through Maya’s choice, team approval, receipt and optional card in sequence, with one clear next button and no hunting below a long table. Add a polished branded example card with active/frozen states, balance and a legible simulation label. Show exact total costs, not “costs a little”. Explain the extra $14.95 in the example and the lower repeat cost.

Add a memorable fee-change challenge. In the isolated demo let the judge raise the example delivery fee from 1 to 2 USDC after Maya agreed to a 359 minimum. Show Maya’s payment paused at 358, allow unaffected teammates to proceed, then request fresh approval or restore the quote. Recompute final totals from the actual scenario. Keep this optional so the default flow stays short.

Add a QR code for opening the anonymous demo on a phone. If it opens an independent example, label it accordingly. Only claim paired devices if real participant state synchronises securely via an expiring demo session. Never encode a real invite or secret in a public QR.

Run browser tests and inspect actual screenshots at 360, 390, 768 and 1440px. Fix clipped headings, horizontal scrolling, weak contrast, touch targets below 44px and layout jumps. Supply before-and-after screenshots and a measured completion time. Avoid decorative filler.
```

## Prompt 6 — Make adoption and technical proof credible

```text
Upgrade /impact and add an accessible “How to verify” section. Separate the anonymous example, verified testnet settlements and confirmed Vibed sandbox orders visually and in the data model. Show “Pilot not connected” when data is unavailable. Show zero only when a successful query establishes zero. Preserve existing privacy protections and small-cohort suppression, including suppression of totals or ratios that reveal hidden counts.

Show invitations, unique first confirmed choices, Solana choices with denominator, completed payments by network, net test USDC on Solana, unique recipients completing sandbox card orders after a Solana settlement, repeat teams and median decision time. Define time windows, exclusions and deduplication. Do not label a new wallet a new Solana user. Exclude demo sessions, staff test runs, self-payments, bots and seeded data from pilot outcomes.

Provide a separate verification view using explicitly consented demonstration accounts only. Display the route, timestamps, real source and destination explorer links where available, and a redacted sandbox event timeline. Separate testnet settlement from the sandbox card simulation with an explicit boundary. Never expose personal wallet histories, emails, invite links, raw webhook payloads or full provider IDs. Do not claim independent verification from a self-reported badge.

Add tests proving that repeat clicks, resubmitted events and demo resets cannot inflate the numbers. Prepare docs/PILOT.md with an invitation draft for five teams, a neutral test script and three feedback questions. Do not send anything. Keep targets out of measured results.
```

## Prompt 7 — Run the release review and prepare the submission

```text
Act as a sceptical hackathon judge and QA engineer. Use a clean browser and fresh local database. Complete three journeys: anonymous demo, authenticated mixed-network payout, and recipient sandbox card order. Log exactly where each succeeds or stops. Include Base-only, Solana without a card, invalid load, repeat payday, Leo failing once, fee reapproval, expired invite, refresh while pending, duplicate webhook and unauthorised access checks. Confirm frozen-card behaviour and that the sender never sees card activity.

Run the repository’s actual lint, typecheck, unit, integration, Playwright and production build commands. Fix reproducible failures, rerun and record results. Never mark skipped tests as passed. Verify a clean install can run the demo without credentials. Review mobile screenshots, keyboard flow and error recovery.

Write docs/RELEASE.md with environment setup, migrations, Vercel preview steps, rollback and post-deployment smoke checks. Write docs/JUDGE.md containing a 60-second demo, a two-minute technical walkthrough and a concise submission paragraph for Bring Users to Solana using only verified features. Include a table mapping each claim to a URL, test, recording or redacted receipt. Identify any unconfirmed project-token eligibility separately. Keep mainnet disabled.

Finish with a release verdict for each of demo, pilot and submission. Give the three highest-priority unresolved items, the precise actions Harry must take and the exact command to resume. Do not publish or submit without separate approval.
```

## Resume after a context reset

```text
Read Spendable_Claude_Improvements.md and BUILD_STATUS.md. Check the actual working tree and test evidence. Resume at the first unfinished acceptance check, preserve completed work and proceed through the remaining prompts. Report external blockers separately from implementation defects.
```
