import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { getAddressDecoder } from "@solana/kit";
import { decodeFunctionData, zeroHash, type Hex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NETWORKS } from "@/config/networks";
import { calls, parseBaseAddress, tokenMessengerAbi } from "@/providers/base";
import { createCircleProvider, forwardingHook, protocolFee } from "@/providers/circle";
import { addressToBytes32, parseSolanaAddress, usdcAccountFor, verifySolanaSignature } from "@/providers/solana";
import { createVibedProvider, toSafeEvent, verifyVibedSignature } from "@/providers/vibed";

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
afterEach(() => vi.unstubAllGlobals());

describe("Circle route", () => {
  it("builds the documented 32-byte delivery hook", () => {
    expect(forwardingHook()).toBe("0x636374702d666f72776172640000000000000000000000000000000000000000");
  });
  it("builds the 65-byte hook that also opens a USDC account", () => {
    const owner = `0x${"11".repeat(32)}` as Hex;
    const hook = forwardingHook(owner);
    expect((hook.length - 2) / 2).toBe(65);
    expect(hook.slice(2 + 48, 2 + 48 + 8)).toBe("00000000");
    expect(hook.slice(2 + 56, 2 + 56 + 8)).toBe("00000021");
    expect(hook.slice(2 + 64, 2 + 66)).toBe("01");
    expect(hook.endsWith("11".repeat(32))).toBe(true);
  });
  it("matches the fee example in Circle’s guide", () => {
    // 10 USDC at 1.3 bps is 0.0013 USDC.
    expect(protocolFee(10_000_000n, 1.3)).toBe(1_300n);
    expect(protocolFee(1n, 1.3)).toBe(1n);
    expect(protocolFee(10_000_000n, 0)).toBe(0n);
  });
  it("encodes a burn that anyone may deliver, to the USDC account and not the wallet", async () => {
    const owner = parseSolanaAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
    const account = await usdcAccountFor(owner);
    expect(account).not.toBe(owner);
    const call = calls.burn({ kind: "burn", from: `0x${"22".repeat(20)}`, amount: 360_000_000n, mintRecipient: addressToBytes32(account), maxFee: 900_000n, minFinalityThreshold: 1000, hookData: forwardingHook() });
    expect(call.to).toBe(NETWORKS.base.tokenMessengerV2);
    expect(call.chainId).toBe(84532);
    const { args } = decodeFunctionData({ abi: tokenMessengerAbi, data: call.data });
    expect(args).toEqual([360_000_000n, 5, addressToBytes32(account), NETWORKS.base.usdc, zeroHash, 900_000n, 1000, forwardingHook()]);
  });
  it("asks for account setup only when it’s needed, and picks the right speed", async () => {
    const fetcher = reply([
      { finalityThreshold: 1000, minimumFee: 1.3, forwardFee: { low: 1, med: 57_543, high: 3 } },
      { finalityThreshold: 2000, minimumFee: 0, forwardFee: { low: 1, med: 9, high: 3 } },
    ]);
    vi.stubGlobal("fetch", fetcher);
    const circle = createCircleProvider({ baseUrl: "https://iris-api-sandbox.circle.com", speed: "fast" });
    const fees = await circle.getFees(10_000_000n, true);
    expect(fees.maxFee).toBe(58_843n);
    const urls = fetcher.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(urls[0]).toContain("/v2/burn/USDC/fees/6/5?forward=true&includeRecipientSetup=true");
    await circle.getFees(10_000_000n, false);
    expect(String((fetcher.mock.calls[1] as unknown[])[0])).not.toContain("includeRecipientSetup");
  });
  it("reports a missing quote instead of guessing one", async () => {
    vi.stubGlobal("fetch", reply([{ finalityThreshold: 1000, minimumFee: 1 }]));
    await expect(createCircleProvider({ baseUrl: "https://x.test", speed: "fast" }).getFees(1n, false)).rejects.toMatchObject({ code: "NO_QUOTE" });
  });
});

describe("addresses", () => {
  it("rejects typos, contracts and the wrong network", () => {
    expect(() => parseBaseAddress("0x123")).toThrow();
    expect(() => parseBaseAddress("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92267")).toThrow(/typo|valid/);
    expect(() => parseBaseAddress(NETWORKS.base.usdc)).toThrow(/token contract/);
    expect(() => parseBaseAddress(`0x${"0".repeat(40)}`)).toThrow();
    expect(() => parseSolanaAddress(NETWORKS.solana.usdc)).toThrow(/program or token/);
    expect(() => parseSolanaAddress("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266")).toThrow();
  });
  it("checks real ed25519 signatures", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
    const owner = getAddressDecoder().decode(new Uint8Array(raw));
    const signature = new Uint8Array(sign(null, Buffer.from("hello"), privateKey));
    expect(verifySolanaSignature(owner, "hello", signature)).toBe(true);
    expect(verifySolanaSignature(owner, "hello!", signature)).toBe(false);
    expect(verifySolanaSignature(parseSolanaAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"), "hello", signature)).toBe(false);
    expect(verifySolanaSignature(owner, "hello", signature.slice(1))).toBe(false);
  });
});

describe("Vibed sandbox", () => {
  const vibed = createVibedProvider({ baseUrl: "https://vibed.cards", apiKey: "vbd_test_x" });
  const payment = { id: "pay_1", livemode: false, status: "waiting", pay_amount: 113.95, price_usd: 113.95, fee_usd: 3.9, amount_usd: 100 };

  it("sends the documented body with an idempotency key", async () => {
    const fetcher = reply(payment);
    vi.stubGlobal("fetch", fetcher);
    const order = await vibed.createPayment({ operationKey: "key-1", clientRef: "order_1", creditCents: 10_000n, cardId: null });
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://vibed.cards/api/v1/payments");
    expect(JSON.parse(init.body as string)).toEqual({ type: "card", card_type: "online", amount_usd: 100, client_ref: "order_1" });
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("key-1");
    expect(order).toMatchObject({ status: "waiting", payAmountMicro: 113_950_000n, priceCents: 11_395n });
  });
  it.each([[{ ...payment, livemode: true }], [{ ...payment, livemode: undefined }]])("refuses anything not marked sandbox", async (body) => {
    vi.stubGlobal("fetch", reply(body));
    await expect(vibed.getPayment("pay_1")).rejects.toMatchObject({ code: "NOT_SANDBOX" });
  });
  it("never uses a live key", async () => {
    const fetcher = reply(payment);
    vi.stubGlobal("fetch", fetcher);
    await expect(createVibedProvider({ baseUrl: "https://vibed.cards", apiKey: "vbd_live_x" }).getPayment("p")).rejects.toMatchObject({ code: "LIVE_KEY_REFUSED" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("drops card secrets even if a reply contains them", async () => {
    vi.stubGlobal("fetch", reply({ id: "card_1", livemode: false, status: "active", last4: "4242", balance_usd: 87.5, number: "4242424242424242", cvv: "123" }));
    const card = await vibed.getCard("card_1");
    expect(JSON.stringify(card, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))).not.toMatch(/4242424242424242|123"/);
    expect(card.balanceCents).toBe(8_750n);
  });
  it("surfaces provider errors as errors", async () => {
    vi.stubGlobal("fetch", reply({ error: { code: "INSUFFICIENT_BALANCE" } }, 402));
    await expect(vibed.getPayment("p")).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE", retryable: false });
  });
});

describe("webhook signatures", () => {
  const secret = "whsec_test";
  const raw = new TextEncoder().encode('{"id":"evt_1","type":"test.ping"}');
  const good = createHmac("sha256", secret).update(raw).digest("hex");
  it("accepts only the exact bytes and secret", () => {
    expect(verifyVibedSignature(raw, good, secret)).toBe(true);
    expect(verifyVibedSignature(raw, good.toUpperCase(), secret)).toBe(true);
    expect(verifyVibedSignature(new TextEncoder().encode('{"id":"evt_1", "type":"test.ping"}'), good, secret)).toBe(false);
    expect(verifyVibedSignature(raw, good, "other")).toBe(false);
    for (const bad of [null, "", "00", good.slice(2), `${good}00`, `sha256=${good}`, "z".repeat(64)]) expect(verifyVibedSignature(raw, bad, secret)).toBe(false);
    expect(verifyVibedSignature(raw, good, "")).toBe(false);
  });
  it("keeps identifiers and drops everything private", () => {
    const event = toSafeEvent({ id: "evt", type: "card.otp", created_at: "2026-12-31T00:00:00Z", data: { card_id: "card_1", code: "991122", email: "a@b.c", merchant: "Shop" } });
    expect(event).toEqual({ id: "evt", type: "card.otp", createdAt: "2026-12-31T00:00:00.000Z", paymentId: null, cardId: "card_1", orderId: null, sandbox: null });
    expect(toSafeEvent({ type: "x" })).toBeNull();
  });
});

describe("manual delivery", () => {
  it("lists accounts in the order Circle’s program reads them", async () => {
    const { buildReceiveMessageInstruction, usedNonceAccount } = await import("@/providers/solana");
    const { concatHex, pad, toHex } = await import("viem");
    const { AccountRole } = await import("@solana/kit");
    const payer = parseSolanaAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
    const recipient = await usdcAccountFor(payer);
    const nonce = `0x${"ab".repeat(32)}` as Hex;
    const word = (v: bigint) => toHex(v, { size: 32 });
    const message = concatHex([
      toHex(1, { size: 4 }), toHex(6, { size: 4 }), toHex(5, { size: 4 }), nonce, pad("0x01"), addressToBytes32(NETWORKS.solana.tokenMessengerMinterV2 as never), zeroHash,
      toHex(1000, { size: 4 }), toHex(1000, { size: 4 }), toHex(1, { size: 4 }), pad(NETWORKS.base.usdc as Hex), addressToBytes32(recipient), word(10n), pad("0x02"), word(3n), word(2n), word(0n),
    ]);
    const { parseCctpMessage } = await import("@/providers/circle");
    expect(parseCctpMessage(message)).toMatchObject({ sourceDomain: 6, destinationDomain: 5, nonce, burn: { amount: 10n, maxFee: 3n, feeExecuted: 2n, hookData: "0x" } });
    const instruction = await buildReceiveMessageInstruction({ payer, message, attestation: "0x1234", feeRecipient: payer });
    const accounts = instruction.accounts!;
    expect(accounts).toHaveLength(20);
    expect(accounts[0]).toMatchObject({ address: payer, role: AccountRole.WRITABLE_SIGNER });
    expect(accounts[4]!.address).toBe(await usedNonceAccount(nonce));
    expect(accounts[5]!.address).toBe(NETWORKS.solana.tokenMessengerMinterV2);
    expect(accounts[8]!.address).toBe(NETWORKS.solana.messageTransmitterV2);
    expect(accounts[15]!.address).toBe(recipient);
    expect(accounts.at(-1)!.address).toBe(NETWORKS.solana.tokenMessengerMinterV2);
    expect(instruction.data!.length).toBe(8 + 4 + 376 + 4 + 2);
  });
});
