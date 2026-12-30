# Pilot

Goal: five real groups and 25 testers. **This is a target. So far there are none.**

## Invitation to send yourself

> Hi [name], I'm testing Spendable, a way to split a USDC payment so each person picks where they get paid. It uses test money only. You'd open a private link, choose a network, confirm a wallet and tell me what confused you. It should take about ten minutes. Would you try it this week?

Don't mention which network you hope they pick.

## Three questions afterwards

1. Why did you choose that network?
2. What confused you, or made you stop and think?
3. Would you use this for your next payment? Why, or why not?

## Keeping it fair

- Each person decides in their own session. Neither network is preselected, and both show live costs.
- Don't show people the guided example first. Tari and Leo already have choices in it.
- Mark your own accounts with `--staff` so they never count.

## What counts

| Measure | Counted as |
|---|---|
| People invited | Different emails with a link |
| People who chose and agreed | Different signed-in people, by their first agreed choice |
| Chose Solana | Those people whose first agreed choice was Solana |
| Paid on Base or Solana | Different people with a payment we checked on that network |
| Completed a card order | Different people paid on Solana who then finished a sandbox order |
| Repeat teams | Teams with received payments on more than one payday |

"First time using Solana" is what people tell us. It's stored separately and never presented as something we measured. Groups of one to four show as "Fewer than 5".

## Privacy

- **Stop someone's access:** `pnpm pilot:access revoke person@example.com`, or **Cancel link** on the payday.
- **Delete someone's data:** `pnpm pilot:delete person@example.com`, then again with `--yes`. Their name, email, wallet, card record and sign-in go. The amount stays in the lead's total without a name.
- **Delete a payday:** the button on its page.
- Transactions on public test networks can't be deleted. Tell people this before they start.
