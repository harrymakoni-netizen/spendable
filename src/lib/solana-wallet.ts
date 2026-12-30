"use client";

import { useEffect, useState } from "react";
import type { SolanaSignMessageFeature } from "@solana/wallet-standard-features";
import { getWallets } from "@wallet-standard/app";
import type { Wallet } from "@wallet-standard/base";
import type { StandardConnectFeature } from "@wallet-standard/features";
import { bytesToHex } from "viem";

type Features = StandardConnectFeature & SolanaSignMessageFeature;
const isUsable = (wallet: Wallet) =>
  wallet.chains.some((chain) => chain.startsWith("solana:")) && "standard:connect" in wallet.features && "solana:signMessage" in wallet.features;

/** Any wallet that follows the Wallet Standard, which includes Phantom, Solflare and Backpack. */
export function useSolanaWallets(): Wallet[] {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  useEffect(() => {
    const registry = getWallets();
    const update = () => setWallets(registry.get().filter(isUsable));
    update();
    const stop = [registry.on("register", update), registry.on("unregister", update)];
    return () => stop.forEach((off) => off());
  }, []);
  return wallets;
}

export async function connectSolana(wallet: Wallet): Promise<{ address: string; sign: (message: string) => Promise<string> }> {
  const features = wallet.features as unknown as Features;
  const { accounts } = await features["standard:connect"].connect();
  const account = accounts[0];
  if (!account) throw new Error("Your wallet didn’t share an account. Unlock it and try again.");
  return {
    address: account.address,
    async sign(message) {
      const bytes = new TextEncoder().encode(message);
      const [result] = await features["solana:signMessage"].signMessage({ account, message: bytes });
      // A wallet that signs altered text would fail the server check in a confusing way, so stop here.
      if (!result || result.signedMessage.length !== bytes.length || result.signedMessage.some((b, i) => b !== bytes[i])) {
        throw new Error("This wallet changed the message before signing it. Try another Solana wallet.");
      }
      return bytesToHex(new Uint8Array(result.signature));
    },
  };
}
