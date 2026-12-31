import { decodeEventLog, decodeFunctionData, encodeFunctionData, type Hex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import recorded from "../fixtures/circle-sandbox.json";
import { NETWORKS } from "@/config/networks";
import { tokenMessengerAbi } from "@/providers/base";
import { createCircleProvider, forwardingHook, isSolanaSignature } from "@/providers/circle";

/**
 * Our code against replies the real sandbox gave. This checks formats only.
 * It isn’t a Spendable payment, and none of these transfers went to Solana.
 */
const answer = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body))));
const circle = createCircleProvider({ baseUrl: "https://iris-api-sandbox.circle.com", speed: "fast" });
const SOLANA_TX = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
afterEach(() => vi.unstubAllGlobals());

describe("formats the real service uses", () => {
  it("reads the live fee reply", async () => {
    answer(recorded.fees);
    // 360 USDC at 1.3 bps is 0.0468, plus delivery and opening the account.
    expect(await circle.getFees(360_000_000n, true)).toMatchObject({ protocolFee: 46_800n, forwardFee: 121_932n, maxFee: 168_732n, finalityThreshold: 1000 });
  });
  it("decodes a real forwarded message exactly as Circle does", async () => {
    answer(recorded.forwarded);
    const reply = await circle.getMessage(recorded.forwarded.sourceTxHash);
    if (reply.state !== "attested") throw new Error("expected an attested message");
    const want = recorded.forwardedDecoded;
    expect(reply.forward).toBe("confirmed");
    expect(reply.message).toMatchObject({ sourceDomain: want.sourceDomain, destinationDomain: want.destinationDomain, nonce: recorded.forwarded.messages[0]!.eventNonce });
    expect(reply.message.burn).toMatchObject({ amount: BigInt(want.amount), maxFee: BigInt(want.maxFee), feeExecuted: BigInt(want.feeExecuted), expirationBlock: BigInt(want.expirationBlock), hookData: want.hookData });
    expect(`0x${reply.message.burn.messageSender.slice(-40)}`).toBe(want.messageSender);
    expect(reply.destinationTx).toBeNull(); // an Ethereum hash can’t be a Solana delivery
  });
  it("builds the same call and hook that a completed forwarded transfer used", () => {
    const { functionName, args } = decodeFunctionData({ abi: tokenMessengerAbi, data: recorded.forwardedCall as Hex });
    expect(functionName).toBe("depositForBurnWithHook");
    expect(args!.at(-1)).toBe(forwardingHook());
    expect(encodeFunctionData({ abi: tokenMessengerAbi, functionName: "depositForBurnWithHook", args: args as never })).toBe(recorded.forwardedCall);
  });
  it("reads a real burn event from Circle’s contract on Base Sepolia", () => {
    expect(recorded.burnLog.address).toBe(NETWORKS.base.tokenMessengerV2);
    const { args } = decodeEventLog({ abi: tokenMessengerAbi, eventName: "DepositForBurn", topics: recorded.burnLog.topics as [Hex, ...Hex[]], data: recorded.burnLog.data as Hex });
    expect(args).toMatchObject({ burnToken: NETWORKS.base.usdc, amount: 20_000n, maxFee: 1n, minFinalityThreshold: 1000, hookData: "0x" });
  });
});

describe("which delivery to believe", () => {
  const message = recorded.forwarded.messages[0]!;
  const withFields = (fields: object) => answer({ messages: [{ ...message, forwardTxHash: undefined, destinationMintTxHash: undefined, ...fields }] });
  const read = async () => { const r = await circle.getMessage("0x1"); return r.state === "attested" ? [r.forward, r.destinationTx] : [r.state, r.reason]; };

  it("prefers the mint Circle saw over the one it’s still trying", async () => {
    const other = SOLANA_TX.replace("5VER", "4VER");
    withFields({ forwardState: "PENDING", forwardTxHash: other });
    expect(await read()).toEqual(["pending", other]);
    withFields({ forwardState: "COMPLETE", forwardTxHash: other, destinationMintTxHash: SOLANA_TX });
    expect(await read()).toEqual(["confirmed", SOLANA_TX]);
    withFields({ forwardState: undefined });
    expect(await read()).toEqual(["none", null]);
  });
  it("says why Circle is waiting", async () => {
    answer({ messages: [{ message: "0x", attestation: "PENDING", status: "pending_confirmations", delayReason: "insufficient_fee" }] });
    expect(await read()).toEqual(["waiting", "insufficient_fee"]);
  });
  it("only accepts a Solana signature as a Solana delivery", () => {
    expect(isSolanaSignature(SOLANA_TX)).toBe(true);
    for (const bad of ["", "0x26e73311cc4753639696e025891629a7a1c223170564e1bdbda8f135fe284f75", "0OIl", SOLANA_TX + SOLANA_TX]) expect(isSolanaSignature(bad)).toBe(false);
  });
});
