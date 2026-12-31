# First real test transfers

You run this on your own computer, with your own **throwaway** test wallet. Nothing here can touch real money: the code only knows Base Sepolia and Solana devnet.

**How far it's been proven so far**

| Stage | State |
|---|---|
| Contracts, burn event, call format and `cctp-forward` hook | Match real, completed Base Sepolia transfers by other people, and Circle's own record of them (`tests/unit/circle-live.test.ts`) |
| Circle's fee reply for Base Sepolia to Solana devnet | Read live on 31 December: 0.076 USDC, or 0.122 when Circle opens the USDC account, plus 0.013% |
| A payment made by Spendable | **Unverified.** Only run against local stand-ins |
| Delivery to a Solana devnet wallet | **Unverified** |

## Before you start

1. Make a new wallet you'll never use for real funds. Export its private key.
2. In `.env.local`, set `VERIFY_BASE_SEPOLIA_KEY=0x…`. Don't paste it anywhere else.
3. Get test USDC on **Base Sepolia** from https://faucet.circle.com, and a little Base Sepolia ETH from any faucet.
4. Have two Solana wallets (Phantom or Solflare) and one Base wallet to receive.
5. `pnpm verify:config`. Base Sepolia, Solana devnet and Circle should all say `ok`.

## Three transfers

The second one opens a USDC account. The third goes to the same kind of wallet but shows a second recipient.

```bash
# 1. Base control. An ordinary test USDC transfer.
pnpm verify:route --to <base wallet> --network base --amount 1 --send

# 2. First Solana person. Leave out --send first to see the price and change nothing.
pnpm verify:route --to <solana wallet A> --amount 5
pnpm verify:route --to <solana wallet A> --amount 5 --send

# 3. Second Solana person
pnpm verify:route --to <solana wallet B> --amount 5 --send
```

Each one prints the exact amount, fee and addresses before sending, then checks the result itself: right token, sender, recipient, amount and network, and that it's final. It saves a file in `evidence/` with both explorer links.

## If something interrupts it

| What happened | Do this |
|---|---|
| You closed the terminal | Run the same command with `--resume <burn hash>`. A second `--send` is refused while one is unfinished |
| "Still waiting after 30 minutes" | The burn is safe. Use `--resume` |
| "Circle approved this but couldn't deliver it" | `pnpm verify:finish-mint --burn <burn hash>`, then add `--send`. It needs a little devnet SOL. Each transfer can only be delivered once |
| "Not enough test USDC" or no gas | Use the faucets, then run it again. Nothing was sent |

## Then through the app

1. Finish docs/PILOT_SETUP.md, steps 1 to 7.
2. Create a payday for three email addresses you own. Pay from the throwaway wallet.
3. Choose Base for one and Solana for two. Agree, review, sign.
4. Open the payment history on the payday. Both links should appear on Solana payments, and only after the checks pass.
5. Mark those accounts as staff so they never count as users: `pnpm pilot:access add <email> --staff`.

When these have run, move the matching rows in BUILD_STATUS.md to **verified testnet** and add the explorer links.
