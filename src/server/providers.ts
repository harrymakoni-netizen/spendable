import "server-only";
import { env } from "@/config/env";
import { createBaseProvider } from "@/providers/base";
import { createCircleProvider } from "@/providers/circle";
import { createSolanaProvider } from "@/providers/solana";
import { createVibedProvider } from "@/providers/vibed";

export type Providers = {
  base: ReturnType<typeof createBaseProvider>;
  solana: ReturnType<typeof createSolanaProvider>;
  circle: ReturnType<typeof createCircleProvider>;
  vibed: ReturnType<typeof createVibedProvider>;
};

let cached: Providers | undefined;

export function providers(): Providers {
  if (!cached) {
    const config = env();
    cached = {
      base: createBaseProvider({ rpcUrl: config.baseRpcUrl, minConfirmations: 5 }),
      solana: createSolanaProvider({ rpcUrl: config.solanaRpcUrl }),
      circle: createCircleProvider({ baseUrl: config.irisUrl, speed: config.CCTP_SPEED }),
      vibed: createVibedProvider({ baseUrl: config.vibedBaseUrl, apiKey: config.VIBED_API_KEY }),
    };
  }
  return cached;
}

/** Tests swap single adapters to force failures. */
export function setProviders(next: Providers | undefined): void {
  cached = next;
}
