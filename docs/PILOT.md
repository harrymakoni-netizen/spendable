# Pilot

Nothing here has been sent to anyone. **So far there are no pilot users.**

## Invitation for five teams

Send it yourself, to groups who already split pay. Freelance crews, small studios and student project teams are a good fit.

> Subject: Could your team test how you'd like to be paid?
>
> Hi [name],
>
> I'm testing Spendable, a way to split one USDC payment so each person picks where their share goes. I'm looking for five small teams, and yours came to mind because you already split pay on [project].
>
> It takes about ten minutes. You'd set up one pretend payday for two to five people, and each of them would open a private link, compare two networks and pick one. It's all test money, so nobody can lose anything, and nobody needs to buy crypto.
>
> You'd each need an email address and a free wallet app. If someone doesn't have one, the link explains how to get it.
>
> I'd ask three short questions at the end. Would your team be up for it this week?
>
> [your name]

Don't say which network you hope they pick, and don't mention cards unless they ask.

## Test script

Read this out, and then stay quiet. If someone asks what to do, say "What would you do if I weren't here?"

1. To the lead: "Your client has paid you 1,200 test USDC. Split it between your team, then send each person their link."
2. To each person, separately: "You've been sent a link about a payment. Open it and do what you'd normally do."
3. To the lead: "Pay whoever is ready."
4. To each person: "Tell me what happened to your money, in your own words."

Write down where they stop, what they say out loud, and how long the choice takes. Don't explain fees, networks or cards before they've chosen. Don't show anyone the guided example first, because Tari and Leo already have choices in it.

## Three questions afterwards

1. Why did you choose that network?
2. What confused you, or made you stop and think?
3. Would you use this for your next payment? Why, or why not?

## Target, kept apart from results

The aim is five teams and 25 people. A target is never a result, so it doesn't appear on the site.

## Keeping it fair

- Each person decides in their own session. Neither network is preselected, and both show live costs.
- Mark your own accounts with `--staff` so they never count.

## What counts

| Measure | Counted as |
|---|---|
| People invited | Different emails with a link |
| People who chose and agreed | Different signed-in people, by their first agreed choice |
| Chose Solana | Those people whose first agreed choice was Solana |
| Paid on Base or Solana | Different people with our own finalised receipt for that network |
| Completed a card order | Different people paid on Solana who then finished a sandbox order |
| Repeat teams | Teams with received payments on more than one payday |

The period runs from the first invitation until now. "First time using Solana" is what people tell us. It's stored separately and never presented as something we measured.

A figure is hidden if it covers one to four people, or if subtracting it from another would reveal a group that small. Test USDC on Solana is rounded down to the nearest 50. Left out: staff accounts and anything they run, people on the lead's own team, anything recorded against local stand-ins, and links nobody decided on. The guided example never reaches the database.

## The public proof page

`/verify` shows demonstration payments by **your own** test accounts, never by testers. Both sides must be staff accounts that agreed:

```bash
pnpm pilot:proof add <your email>         # says exactly what becomes public
pnpm pilot:proof add <your email> --yes
```

Use throwaway wallets, because explorer pages show everything a wallet has done.

## Privacy

- **Stop someone's access:** `pnpm pilot:access revoke person@example.com`, or **Cancel link** on the payday.
- **Delete someone's data:** `pnpm pilot:delete person@example.com`, then again with `--yes`. Their name, email, wallet, card record and sign-in go. The amount stays in the lead's total without a name.
- **Delete a payday:** the button on its page.
- Transactions on public test networks can't be deleted. Tell people this before they start.
