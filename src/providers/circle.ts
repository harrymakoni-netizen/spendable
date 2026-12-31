import { bytesToHex, concatHex, hexToBytes, sliceHex, stringToHex, toHex, type Hex } from "viem";
import { z } from "zod";
import { FINALITY, NETWORKS } from "@/config/networks";
import { ProviderError } from "./errors";

/**
 * Circle Forwarding Service hook data for Solana.
 * bytes 0–23 "cctp-forward", 24–27 version 0, 28–31 payload length,
 * then (only when an account must be created) flag 1 and the wallet address.
 */
export function forwardingHook(createAccountFor?: Hex): Hex {
  const magic = stringToHex("cctp-forward", { size: 24 });
  const version = toHex(0, { size: 4 });
  if (!createAccountFor) return concatHex([magic, version, toHex(0, { size: 4 })]);
  if (hexToBytes(createAccountFor).length !== 32) throw new Error("Owner must be 32 bytes.");
  return concatHex([magic, version, toHex(33, { size: 4 }), toHex(1, { size: 1 }), createAccountFor]);
}

export type CctpMessage = {
  version: number;
  sourceDomain: number;
  destinationDomain: number;
  nonce: Hex;
  recipient: Hex;
  destinationCaller: Hex;
  finalityThresholdExecuted: number;
  burn: {
    burnToken: Hex;
    mintRecipient: Hex;
    amount: bigint;
    messageSender: Hex;
    maxFee: bigint;
    feeExecuted: bigint;
    expirationBlock: bigint;
    hookData: Hex;
  };
};

/** CCTP V2 wire format: 148-byte header, then BurnMessageV2. */
export function parseCctpMessage(message: Hex): CctpMessage {
  const length = hexToBytes(message).length;
  if (length < 148 + 228) throw new Error("The transfer message is too short.");
  const uint = (start: number, end: number) => BigInt(sliceHex(message, start, end));
  const body = 148;
  return {
    version: Number(uint(0, 4)),
    sourceDomain: Number(uint(4, 8)),
    destinationDomain: Number(uint(8, 12)),
    nonce: sliceHex(message, 12, 44),
    recipient: sliceHex(message, 76, 108),
    destinationCaller: sliceHex(message, 108, 140),
    finalityThresholdExecuted: Number(uint(144, 148)),
    burn: {
      burnToken: sliceHex(message, body + 4, body + 36),
      mintRecipient: sliceHex(message, body + 36, body + 68),
      amount: uint(body + 68, body + 100),
      messageSender: sliceHex(message, body + 100, body + 132),
      maxFee: uint(body + 132, body + 164),
      feeExecuted: uint(body + 164, body + 196),
      expirationBlock: uint(body + 196, body + 228),
      hookData: length > body + 228 ? sliceHex(message, body + 228) : "0x",
    },
  };
}

const FeeTier = z.object({
  finalityThreshold: z.number().int(),
  minimumFee: z.number().nonnegative(),
  forwardFee: z.object({ low: z.number(), med: z.number(), high: z.number() }).partial().optional(),
});
const FeeResponse = z.array(FeeTier);

const MessageResponse = z.object({
  messages: z.array(
    z.object({
      message: z.string().nullish(),
      attestation: z.string().nullish(),
      eventNonce: z.string().nullish(),
      status: z.string(),
      forwardState: z.string().nullish(),
      forwardTxHash: z.string().nullish(),
      destinationMintTxHash: z.string().nullish(),
      delayReason: z.string().nullish(),
    }),
  ),
});

export type TransferFees = {
  finalityThreshold: number;
  protocolFee: bigint;
  forwardFee: bigint;
  maxFee: bigint;
};

/** Basis points can be fractional (1.3), so scale by the text, not a float product. */
export function protocolFee(amount: bigint, minimumFeeBps: number): bigint {
  const [whole = "0", fraction = ""] = minimumFeeBps.toFixed(4).split(".");
  const scaled = BigInt(whole + fraction.padEnd(4, "0"));
  const denominator = 10_000n * 10_000n;
  return (amount * scaled + denominator - 1n) / denominator;
}

/** 64 bytes in base58. Circle’s schema describes these fields as 0x hashes, which a Solana delivery can’t be. */
export const isSolanaSignature = (value: string | null | undefined): value is string => Boolean(value && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(value));

/** Circle’s documented reasons for holding a transfer back. */
export function delayText(reason: string | null): string | null {
  switch (reason) {
    case "insufficient_fee":
      return "Circle is waiting for Base to finalise this, because the fast fee has gone up. It takes longer but costs no more.";
    case "amount_above_max":
    case "insufficient_allowance_available":
      return "Circle is waiting for Base to finalise this, because fast transfers are at their limit. It takes longer but costs no more.";
    default:
      return null;
  }
}

export type AttestedMessage =
  | { state: "waiting"; reason: string | null }
  | {
      state: "attested";
      raw: Hex;
      attestation: Hex;
      message: CctpMessage;
      forward: "none" | "pending" | "confirmed" | "failed";
      destinationTx: string | null;
    };

export type CircleProvider = ReturnType<typeof createCircleProvider>;

export function createCircleProvider(options: { baseUrl: string; speed: "fast" | "standard" }) {
  async function get(path: string): Promise<{ status: number; body: unknown }> {
    let response: Response;
    try {
      response = await fetch(new URL(path, options.baseUrl), {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
      });
    } catch {
      throw new ProviderError("circle", "UNREACHABLE", "Circle’s transfer service didn’t answer.", true);
    }
    if (response.status === 404) return { status: 404, body: null };
    if (response.status === 429) throw new ProviderError("circle", "RATE_LIMITED", "Circle asked us to slow down.", true);
    if (!response.ok) {
      throw new ProviderError("circle", `HTTP_${response.status}`, "Circle’s transfer service returned an error.", response.status >= 500);
    }
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  return {
    /** Live fee for Base Sepolia → Solana devnet, including delivery and account setup when needed. */
    async getFees(amount: bigint, needsAccount: boolean): Promise<TransferFees> {
      const query = new URLSearchParams({ forward: "true" });
      if (needsAccount) query.set("includeRecipientSetup", "true");
      const { body } = await get(`/v2/burn/USDC/fees/${NETWORKS.base.cctpDomain}/${NETWORKS.solana.cctpDomain}?${query}`);
      const tiers = FeeResponse.safeParse(body);
      const wanted = FINALITY[options.speed];
      const tier = tiers.success ? tiers.data.find((entry) => entry.finalityThreshold === wanted) : undefined;
      const forward = tier?.forwardFee?.med;
      if (!tier || forward === undefined || !Number.isSafeInteger(forward) || forward < 0) {
        throw new ProviderError("circle", "NO_QUOTE", "Circle didn’t return a delivery fee for this route.", true);
      }
      const protocol = protocolFee(amount, tier.minimumFee);
      return {
        finalityThreshold: wanted,
        protocolFee: protocol,
        forwardFee: BigInt(forward),
        maxFee: protocol + BigInt(forward),
      };
    },

    async getMessage(txHash: string): Promise<AttestedMessage> {
      const { status, body } = await get(`/v2/messages/${NETWORKS.base.cctpDomain}?transactionHash=${encodeURIComponent(txHash)}`);
      if (status === 404) return { state: "waiting", reason: null };
      const parsed = MessageResponse.safeParse(body);
      if (!parsed.success) throw new ProviderError("circle", "BAD_RESPONSE", "Circle sent a reply we couldn’t read.", true);
      if (parsed.data.messages.length > 1) {
        throw new ProviderError("circle", "AMBIGUOUS", "That transaction holds more than one transfer.", false);
      }
      const entry = parsed.data.messages[0];
      const isHex = (value: string | null | undefined): value is Hex => Boolean(value && /^0x[0-9a-fA-F]+$/.test(value));
      if (!entry || entry.status !== "complete" || !isHex(entry.message) || !isHex(entry.attestation)) {
        return { state: "waiting", reason: entry?.delayReason ?? null };
      }
      const forwardState = entry.forwardState?.toUpperCase();
      return {
        state: "attested",
        raw: entry.message,
        attestation: entry.attestation,
        message: parseCctpMessage(entry.message),
        forward:
          forwardState === "CONFIRMED" || forwardState === "COMPLETE"
            ? "confirmed"
            : forwardState === "FAILED"
              ? "failed"
              : forwardState
                ? "pending"
                : "none",
        // The mint Circle saw land comes first. The forwarder’s own transaction may still be pending, or get replaced.
        destinationTx: [entry.destinationMintTxHash, entry.forwardTxHash].map((hash) => hash?.trim()).find(isSolanaSignature) ?? null,
      };
    },
  };
}

export { bytesToHex };
