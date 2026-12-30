/**
 * Test-network configuration only. Mainnet addresses are deliberately absent:
 * this build has no code path that can send real funds.
 *
 * Verified 2026-12-31 against Circle’s published tables (see docs/INTEGRATIONS.md).
 */
export const NETWORKS = {
  base: {
    label: "Base",
    testnetLabel: "Base Sepolia",
    chainId: 84532,
    cctpDomain: 6,
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdcDecimals: 6,
    tokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
    explorerTx: (hash: string) => `https://sepolia.basescan.org/tx/${hash}`,
  },
  solana: {
    label: "Solana",
    testnetLabel: "Solana devnet",
    cluster: "devnet",
    walletChain: "solana:devnet",
    cctpDomain: 5,
    usdc: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    usdcDecimals: 6,
    tokenMessengerMinterV2: "CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe",
    messageTransmitterV2: "CCTPV2Sm4AdWt5296sk4P66VBZ7bEhcARwFaaS9YPbeC",
    explorerTx: (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
  },
} as const;

/** Circle’s CCTP V2 finality thresholds. 1000 is Fast Transfer, 2000 is Standard. */
export const FINALITY = { fast: 1000, standard: 2000 } as const;

export type Chain = keyof typeof NETWORKS;

export function isChain(value: unknown): value is Chain {
  return value === "base" || value === "solana";
}
