"use client";

import { useEffect, useState } from "react";
import { getAddress, stringToHex, type Hex } from "viem";
import { NETWORKS } from "@/config/networks";

type Provider = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
export type EvmWallet = { id: string; name: string; provider: Provider };

/** Wallets announce themselves (EIP-6963), so nothing has to guess at window.ethereum. */
export function useEvmWallets(): EvmWallet[] {
  const [wallets, setWallets] = useState<EvmWallet[]>([]);
  useEffect(() => {
    const onAnnounce = (event: Event) => {
      const { info, provider } = (event as CustomEvent<{ info: { uuid: string; name: string }; provider: Provider }>).detail;
      setWallets((now) => (now.some((w) => w.id === info.uuid) ? now : [...now, { id: info.uuid, name: info.name, provider }]));
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const fallback = setTimeout(() => {
      const legacy = (window as { ethereum?: Provider }).ethereum;
      if (legacy) setWallets((now) => (now.length > 0 ? now : [{ id: "injected", name: "Browser wallet", provider: legacy }]));
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(fallback);
    };
  }, []);
  return wallets;
}

const errorCode = (error: unknown): number | undefined => {
  const e = error as { code?: number; data?: { originalError?: { code?: number } }; cause?: { code?: number } } | null;
  return e?.data?.originalError?.code ?? e?.code ?? e?.cause?.code;
};

/** The person pressed “reject”. Any other failure is treated as unknown, because a payment may exist. */
export const isRejection = (error: unknown) => errorCode(error) === 4001;

export async function connectEvm(wallet: EvmWallet): Promise<string> {
  const accounts = (await wallet.provider.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts[0]) throw new Error("Your wallet didn’t share an account. Unlock it and try again.");
  return getAddress(accounts[0]);
}

export async function switchToBaseSepolia(wallet: EvmWallet): Promise<void> {
  const chainId = `0x${NETWORKS.base.chainId.toString(16)}`;
  if ((await wallet.provider.request({ method: "eth_chainId" })) === chainId) return;
  try {
    await wallet.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if (errorCode(error) !== 4902) throw new Error("Switch your wallet to Base Sepolia, then try again.");
    await wallet.provider.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId, chainName: "Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://sepolia.base.org"], blockExplorerUrls: ["https://sepolia.basescan.org"] }],
    });
  }
  if ((await wallet.provider.request({ method: "eth_chainId" })) !== chainId) throw new Error("Switch your wallet to Base Sepolia, then try again.");
}

export async function signEvm(wallet: EvmWallet, address: string, message: string): Promise<string> {
  return (await wallet.provider.request({ method: "personal_sign", params: [stringToHex(message), address] })) as string;
}

export async function sendCall(wallet: EvmWallet, from: string, call: { to: string; data: string; value: string }): Promise<Hex> {
  const hash = await wallet.provider.request({ method: "eth_sendTransaction", params: [{ from, to: call.to, data: call.data, value: call.value }] });
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("Your wallet didn’t return a transaction.");
  return hash as Hex;
}
