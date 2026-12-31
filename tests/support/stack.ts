/**
 * Local stand-ins for the outside world, for tests and offline development.
 *
 *   Postgres   a real server, with the real migrations and row security
 *   Base       a real EVM (anvil) on chain id 84532, with stand-in contracts
 *   Solana     a stand-in RPC that answers the four calls the app makes
 *   Circle     a stand-in for the fee and message endpoints
 *   Vibed      a stand-in for the documented sandbox endpoints and webhooks
 *
 * Records made against these are tagged local_stack and never count as testnet
 * evidence. Passing here does not verify any external provider.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import {
  concatHex, createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, pad, parseAbi, toHex, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { NETWORKS } from "../../src/config/networks";
import { tokenMessengerAbi } from "../../src/providers/base";
import { bytes32ToAddress, usdcAccountFor, usedNonceAccount } from "../../src/providers/solana";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, "../..");

/** Anvil’s published development key. Worthless everywhere else. */
export const LEAD_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
export const leadAccount = privateKeyToAccount(LEAD_KEY);

export type Ports = { anvil: number; iris: number; solana: number; vibed: number };
export const DEFAULT_PORTS: Ports = { anvil: 8545, iris: 8801, solana: 8802, vibed: 8803 };

const localAbi = parseAbi(["function mint(address to, uint256 amount)"]);

export type Controls = {
  /** Circle hasn’t attested yet. */
  holdAttestation: boolean;
  /** Attested, but the forwarder hasn’t delivered. */
  holdForward: boolean;
  /** The forwarder gave up. */
  failForward: boolean;
  /** Circle names a delivery that never lands, and a different one does. */
  replacedForward: boolean;
  /** The delivery exists but isn’t final yet. */
  holdFinality: boolean;
  /** Deliver to the wrong account, to prove the check catches it. */
  misdeliver: boolean;
  /** Low, base-unit delivery fee. */
  forwardFee: number;
  circleDown: boolean;
  vibedDown: boolean;
  /** Accept an order but lose the reply, like a timeout after the write. */
  vibedDropCreateReply: boolean;
  /** Payments stay at this status after the sandbox pay call. */
  /** Refuse new orders outright, like a paused card type. */
  vibedRefuse: boolean;
  vibedStickAt: null | "paid" | "processing" | "underpaid" | "failed" | "expired";
};

const DEFAULTS: Controls = {
  holdAttestation: false, holdForward: false, failForward: false, replacedForward: false, holdFinality: false, misdeliver: false, forwardFee: 512_400,
  circleDown: false, vibedDown: false, vibedDropCreateReply: false, vibedRefuse: false, vibedStickAt: null,
};

function compile(): { usdc: Hex; messenger: Hex } {
  const solc = require("solc") as { compile(input: string): string };
  const output = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { "LocalChain.sol": { content: readFileSync(path.join(ROOT, "contracts/local/LocalChain.sol"), "utf8") } },
        settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["evm.deployedBytecode.object"] } } },
      }),
    ),
  ) as {
    errors?: { severity: string; formattedMessage: string }[];
    contracts: Record<string, Record<string, { evm: { deployedBytecode: { object: string } } }>>;
  };
  const failure = output.errors?.find((e) => e.severity === "error");
  if (failure) throw new Error(failure.formattedMessage);
  const get = (name: string) => `0x${output.contracts["LocalChain.sol"]![name]!.evm.deployedBytecode.object}` as Hex;
  return { usdc: get("LocalUSDC"), messenger: get("LocalTokenMessengerV2") };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

type Reply = { status: number; body: unknown } | "drop";
function serve(port: number, handler: (request: IncomingMessage, body: string) => Promise<Reply>): Promise<Server> {
  const server = createServer((request, response) => {
    void (async () => {
      try {
        const reply = await handler(request, await readBody(request));
        if (reply === "drop") return void request.socket.destroy();
        response.writeHead(reply.status, { "content-type": "application/json" });
        response.end(JSON.stringify(reply.body, (_k, v: unknown) => (typeof v === "bigint" ? Number(v) : v)));
      } catch (error) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: String(error) }));
      }
    })();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

type Mint = { signature: string; nonceAccount: string; account: string; owner: string; amount: bigint; before: bigint; slot: number };
type Burn = { nonce: Hex; message: Hex; fee: bigint; mint: Mint | null };

const base58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function fakeSignature(seed: string): string {
  // 64 bytes in base58, deterministic per burn so retries see the same delivery.
  let n = BigInt(`0x01${createHash("sha512").update(seed).digest("hex").slice(2)}`);
  let out = "";
  while (n > 0n) {
    out = base58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return out;
}

export type Stack = Awaited<ReturnType<typeof startProviders>>;

export async function startProviders(options: { ports?: Ports; webhook?: { url: string; secret: string }; blockTime?: number } = {}) {
  const ports = options.ports ?? DEFAULT_PORTS;
  const controls: Controls = { ...DEFAULTS };
  const rpcUrl = `http://127.0.0.1:${ports.anvil}`;
  const chain = {
    id: NETWORKS.base.chainId, name: "Local Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  } as const;

  /* ---- Base ---- */
  const anvil: ChildProcess = spawn(
    path.join(ROOT, "node_modules/.bin/anvil"),
    ["--port", String(ports.anvil), "--chain-id", String(chain.id), "--silent", ...(options.blockTime ? ["--block-time", String(options.blockTime)] : [])],
    { stdio: "ignore", detached: process.platform !== "win32", shell: process.platform === "win32" },
  );
  const reader = createPublicClient({ chain, transport: http(rpcUrl), pollingInterval: 100 });
  const wallet = createWalletClient({ chain, transport: http(rpcUrl), account: leadAccount });
  const test = createTestClient({ mode: "anvil", chain, transport: http(rpcUrl) });
  for (let attempt = 0; ; attempt++) {
    try {
      await reader.getChainId();
      break;
    } catch (error) {
      if (attempt > 100) throw error;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const code = compile();
  await test.setCode({ address: NETWORKS.base.usdc as Address, bytecode: code.usdc });
  await test.setCode({ address: NETWORKS.base.tokenMessengerV2 as Address, bytecode: code.messenger });

  async function fund(address: Address, micro: bigint) {
    const hash = await wallet.sendTransaction({
      to: NETWORKS.base.usdc as Address,
      data: encodeFunctionData({ abi: localAbi, functionName: "mint", args: [address, micro] }),
    });
    await reader.waitForTransactionReceipt({ hash });
  }
  await fund(leadAccount.address, 100_000_000_000n);

  /* ---- Circle and Solana ---- */
  const solanaBalances = new Map<string, { owner: string; amount: bigint; mint?: string }>();
  const burns = new Map<string, Burn>();
  let slot = 300_000_000;

  async function burnFor(txHash: string): Promise<Burn | null> {
    const known = burns.get(txHash);
    if (known) return known;
    const receipt = await reader.getTransactionReceipt({ hash: txHash as Hex }).catch(() => null);
    if (!receipt || receipt.status !== "success") return null;
    const { decodeEventLog } = await import("viem");
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== NETWORKS.base.tokenMessengerV2.toLowerCase()) continue;
      const { args } = decodeEventLog({ abi: tokenMessengerAbi, eventName: "DepositForBurn", topics: log.topics, data: log.data });
      const nonce = `0x${createHash("sha256").update(txHash).digest("hex")}` as Hex;
      const fee = args.maxFee;
      const word = (v: bigint) => toHex(v, { size: 32 });
      const program = (await import("../../src/providers/solana")).addressToBytes32(NETWORKS.solana.tokenMessengerMinterV2 as never);
      const message = concatHex([
        toHex(1, { size: 4 }), toHex(6, { size: 4 }), toHex(5, { size: 4 }), nonce, pad(NETWORKS.base.tokenMessengerV2 as Hex), program,
        args.destinationCaller, toHex(args.minFinalityThreshold, { size: 4 }), toHex(args.minFinalityThreshold, { size: 4 }),
        toHex(1, { size: 4 }), pad(args.burnToken), args.mintRecipient, word(args.amount), pad(args.depositor), word(args.maxFee), word(fee), word(0n),
        args.hookData,
      ]);
      const burn: Burn = { nonce, message, fee, mint: null };
      burns.set(txHash, burn);
      return burn;
    }
    return null;
  }

  async function deliver(txHash: string, burn: Burn): Promise<Mint> {
    if (burn.mint) return burn.mint;
    const { parseCctpMessage } = await import("../../src/providers/circle");
    const parsed = parseCctpMessage(burn.message);
    let account: string = bytes32ToAddress(parsed.burn.mintRecipient);
    const hook = parsed.burn.hookData;
    const created = hook.length === 2 + 65 * 2 ? bytes32ToAddress(`0x${hook.slice(2 + 33 * 2)}`) : null;
    const known = solanaBalances.get(account);
    if (!known && !created) throw new Error("recipient account missing and setup was not requested");
    let owner: string = known?.owner ?? created!;
    if (controls.misdeliver) {
      owner = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
      account = await usdcAccountFor(owner as never);
    }
    const before = solanaBalances.get(account)?.amount ?? 0n;
    const amount = parsed.burn.amount - parsed.burn.feeExecuted;
    solanaBalances.set(account, { owner, amount: before + amount });
    burn.mint = { signature: fakeSignature(txHash), nonceAccount: await usedNonceAccount(burn.nonce), account, owner, amount, before, slot: ++slot };
    return burn.mint;
  }

  const iris = await serve(ports.iris, async (request) => {
    if (controls.circleDown) return { status: 503, body: { error: "unavailable" } };
    const url = new URL(request.url!, "http://local");
    if (url.pathname === "/v2/burn/USDC/fees/6/5") {
      const setup = url.searchParams.get("includeRecipientSetup") === "true" ? 310_000 : 0;
      const fee = controls.forwardFee + setup;
      const forwardFee = { low: fee - 1_000, med: fee, high: fee + 2_000 };
      return { status: 200, body: [{ finalityThreshold: 1000, minimumFee: 1.3, forwardFee }, { finalityThreshold: 2000, minimumFee: 0, forwardFee }] };
    }
    if (url.pathname === "/v2/messages/6") {
      const txHash = url.searchParams.get("transactionHash") ?? "";
      const burn = await burnFor(txHash);
      if (!burn) return { status: 404, body: { code: 404, message: "Message hash not found" } };
      if (controls.holdAttestation) {
        return { status: 200, body: { messages: [{ message: "0x", attestation: "PENDING", eventNonce: burn.nonce, status: "pending_confirmations" }] } };
      }
      const done = !controls.holdForward && !controls.failForward ? await deliver(txHash, burn) : null;
      return {
        status: 200,
        body: {
          messages: [{
            message: burn.message, attestation: `0x${"ab".repeat(65)}`, eventNonce: burn.nonce, status: "complete", cctpVersion: 2,
            forwardState: controls.failForward ? "FAILED" : done ? "CONFIRMED" : "PENDING", forwardTxHash: controls.replacedForward ? fakeSignature(`${txHash}:replaced`) : (done?.signature ?? null),
          }],
        },
      };
    }
    return { status: 404, body: {} };
  });

  const solana = await serve(ports.solana, async (_request, body) => {
    const call = JSON.parse(body) as { id: unknown; method: string; params: [string, { commitment?: string }?] };
    const ok = (result: unknown): Reply => ({ status: 200, body: { jsonrpc: "2.0", id: call.id, result } });
    const mints = [...burns.values()].flatMap((b) => (b.mint ? [b.mint] : []));
    switch (call.method) {
      case "getAccountInfo": {
        const entry = solanaBalances.get(call.params[0]);
        if (!entry) return ok({ context: { slot }, value: null });
        return ok({
          context: { slot },
          value: {
            lamports: 2_039_280, owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable: false, rentEpoch: 0, space: 165,
            data: {
              program: "spl-token", space: 165,
              parsed: { type: "account", info: { mint: entry.mint ?? NETWORKS.solana.usdc, owner: entry.owner, state: "initialized", tokenAmount: { amount: entry.amount.toString(), decimals: 6 } } },
            },
          },
        });
      }
      case "getSignaturesForAddress": {
        const mint = mints.find((m) => m.nonceAccount === call.params[0]);
        return ok(mint ? [{ signature: mint.signature, slot: mint.slot, err: null, memo: null, blockTime: null, confirmationStatus: "confirmed" }] : []);
      }
      case "getTransaction": {
        const mint = mints.find((m) => m.signature === call.params[0]);
        if (!mint || (controls.holdFinality && (call.params[1]?.commitment ?? "finalized") === "finalized")) return ok(null);
        const balance = (amount: bigint) => ({ accountIndex: 1, mint: NETWORKS.solana.usdc, owner: mint.owner, uiTokenAmount: { amount: amount.toString(), decimals: 6, uiAmountString: "" } });
        return ok({
          slot: mint.slot, blockTime: null, version: 0,
          meta: { err: null, fee: 5000, preTokenBalances: mint.before ? [balance(mint.before)] : [], postTokenBalances: [balance(mint.before + mint.amount)] },
          transaction: {
            signatures: [mint.signature],
            message: { accountKeys: ["11111111111111111111111111111111", mint.account, mint.nonceAccount, NETWORKS.solana.messageTransmitterV2].map((pubkey) => ({ pubkey, signer: false, writable: true })), instructions: [] },
          },
        });
      }
      default:
        return { status: 200, body: { jsonrpc: "2.0", id: call.id, error: { code: -32601, message: "Method not found" } } };
    }
  });

  /* ---- Vibed ---- */
  type Payment = { id: string; status: string; type: string; card_id: string | null; amount: number; client_ref: string | null; price: number; fee: number };
  type LocalCard = { id: string; status: string; last4: string; cents: number; client_ref: string | null; tx: { id: string; description: string; amount_usd: number; status: string; decline_reason: string | null; date: string }[] };
  const payments = new Map<string, Payment>();
  const cards = new Map<string, LocalCard>();
  const seenKeys = new Map<string, string>();
  const vibedLog: string[] = [];

  const usd = (cents: number) => Math.round(cents) / 100;
  const paymentBody = (p: Payment) => ({
    id: p.id, object: "payment", livemode: false, status: p.status, purpose: p.type, card_type: "online", card_id: p.card_id, client_ref: p.client_ref, amount_usd: usd(p.amount),
    price_usd: usd(p.price), fee_usd: usd(p.fee), pay_amount: usd(p.price), pay_currency: "USDC", pay_network: "solana", pay_address: "SANDBOX_DO_NOT_PAY",
    received_usdc: ["paid", "processing", "completed"].includes(p.status) ? usd(p.price) : p.status === "underpaid" ? usd(p.price - 100) : null,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });

  async function webhook(type: string, data: unknown, id = `evt_${randomUUID()}`) {
    if (!options.webhook) return;
    const body = JSON.stringify({ id, type, livemode: false, created_at: new Date().toISOString(), data });
    await fetch(options.webhook.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibed-event": type, "x-vibed-test": "1", "x-vibed-signature": createHmac("sha256", options.webhook.secret).update(body).digest("hex") },
      body,
    }).catch(() => undefined);
  }

  const vibed = await serve(ports.vibed, async (request, body) => {
    const url = new URL(request.url!, "http://local");
    const route = `${request.method} ${url.pathname}`;
    vibedLog.push(route);
    if (controls.vibedDown) return { status: 503, body: { error: { code: "UNAVAILABLE" } } };
    if (route === "GET /api/v1/pricing") {
      return { status: 200, body: { card_issue_usd: 20.1, topup_fee_percent: 3, topup_fixed_fee_usd: 0, online_card: { card_issue_usd: 10.05, topup_fee_percent: 3.8, topup_fixed_fee_usd: 0.1, topup_min_usd: 5 } } };
    }
    if (!request.headers.authorization?.startsWith("Bearer vbd_test_")) return { status: 401, body: { error: { code: "UNAUTHORIZED" } } };
    const input = (body ? JSON.parse(body) : {}) as Record<string, unknown>;
    const parts = url.pathname.replace("/api/v1/", "").split("/");
    const key = request.headers["idempotency-key"] as string | undefined;

    if (route === "GET /api/v1/balance") return { status: 200, body: { balance_usd: 1000, livemode: false } };
    if (route === "POST /api/v1/payments") {
      if (key && seenKeys.has(key)) return { status: 200, body: paymentBody(payments.get(seenKeys.get(key)!)!) };
      const amount = Math.round(Number(input.amount_usd) * 100);
      if (controls.vibedRefuse) return { status: 402, body: { error: { code: "INSUFFICIENT_BALANCE" } } };
      if (!(amount >= 500)) return { status: 400, body: { error: { code: "BAD_AMOUNT" } } };
      const isCard = input.type === "card";
      if (!isCard && !cards.has(String(input.card_id))) return { status: 404, body: { error: { code: "CARD_NOT_FOUND" } } };
      const fee = Math.ceil((amount * 38) / 1000) + 10;
      const p: Payment = {
        id: `pay_${randomBytes(8).toString("hex")}`, status: "waiting", type: String(input.type), card_id: isCard ? null : String(input.card_id),
        amount, fee, price: amount + fee + (isCard ? 1005 : 0), client_ref: String(input.client_ref ?? ""),
      };
      payments.set(p.id, p);
      if (key) seenKeys.set(key, p.id);
      if (controls.vibedDropCreateReply) return "drop";
      return { status: 201, body: paymentBody(p) };
    }
    if (request.method === "GET" && parts[0] === "payments") {
      const p = payments.get(parts[1]!);
      return p ? { status: 200, body: paymentBody(p) } : { status: 404, body: { error: { code: "PAYMENT_NOT_FOUND" } } };
    }
    if (request.method === "POST" && parts[0] === "sandbox" && parts[1] === "payments" && parts[3] === "pay") {
      const p = payments.get(parts[2]!);
      if (!p) return { status: 404, body: { error: { code: "PAYMENT_NOT_FOUND" } } };
      if (p.status === "waiting") {
        if (controls.vibedStickAt) {
          p.status = controls.vibedStickAt;
        } else {
          p.status = "completed";
          if (p.type === "card") {
            const card: LocalCard = { id: `card_${randomBytes(6).toString("hex")}`, status: "active", last4: "4242", cents: p.amount, client_ref: p.client_ref, tx: [] };
            cards.set(card.id, card);
            p.card_id = card.id;
          } else {
            cards.get(p.card_id!)!.cents += p.amount;
          }
        }
        const type = p.status === "completed" ? "payment.completed" : `payment.${p.status}`;
        void webhook(type, { card_id: p.card_id, client_ref: p.client_ref, payment: { id: p.id, status: p.status, card_id: p.card_id } });
      }
      return { status: 200, body: { ok: true, livemode: false } };
    }
    const card = cards.get(parts[0] === "sandbox" ? parts[2]! : parts[1]!);
    if (!card) return { status: 404, body: { error: { code: "CARD_NOT_FOUND" } } };
    if (request.method === "GET" && parts.length === 2) {
      return { status: 200, body: { id: card.id, livemode: false, status: card.status, type: "online", last4: card.last4, balance_usd: usd(card.cents), frozen: card.status === "frozen", activation_pending: false, client_ref: card.client_ref } };
    }
    if (request.method === "GET" && parts[2] === "transactions") return { status: 200, body: { livemode: false, data: [...card.tx].reverse() } };
    if (parts[2] === "freeze" || parts[2] === "unfreeze") {
      card.status = parts[2] === "freeze" ? "frozen" : "active";
      return { status: 200, body: { id: card.id, status: card.status, livemode: false } };
    }
    if (parts[0] === "sandbox" && parts[3] === "transactions") {
      if (key && seenKeys.has(key)) return { status: 200, body: { ok: true, livemode: false } };
      if (key) seenKeys.set(key, "purchase");
      const amount = Math.round(Number(input.amount_usd) * 100);
      const declined = input.outcome === "declined" || card.status === "frozen" || amount > card.cents;
      if (!declined) card.cents -= amount;
      card.tx.push({ id: randomUUID(), description: String(input.merchant), amount_usd: usd(amount), status: declined ? "declined" : "success", decline_reason: declined ? (card.status === "frozen" ? "Card is frozen" : "Declined in sandbox") : null, date: new Date().toISOString() });
      return { status: 200, body: { ok: true, livemode: false } };
    }
    if (parts[0] === "sandbox" && parts[3] === "activate") return { status: 200, body: { ok: true, livemode: false } };
    return { status: 404, body: { error: { code: "NOT_FOUND" } } };
  });

  /** Lets browser tests change behaviour from another process. */
  const control = await serve(ports.vibed + 1, async (request, body) => {
    if (request.url === "/reset") Object.assign(controls, DEFAULTS);
    else if (request.url === "/log") return { status: 200, body: vibedLog };
    else Object.assign(controls, JSON.parse(body || "{}"));
    return { status: 200, body: controls };
  });

  return {
    ports, controls, reader, wallet, test, fund, solanaBalances, burns, payments, cards, vibedLog, webhook,
    reset: () => Object.assign(controls, DEFAULTS),
    env: {
      SPENDABLE_MODE: "integration", PROVIDER_STACK: "local", AUTH_PROVIDER: "local", BASE_SEPOLIA_RPC_URL: rpcUrl,
      SOLANA_DEVNET_RPC_URL: `http://127.0.0.1:${ports.solana}`, CIRCLE_IRIS_URL: `http://127.0.0.1:${ports.iris}`,
      VIBED_BASE_URL: `http://127.0.0.1:${ports.vibed}`, VIBED_API_KEY: "vbd_test_local_stand_in",
    },
    async stop() {
      // npm’s launcher starts anvil as a child, so stop the whole group.
      if (process.platform !== "win32" && anvil.pid) process.kill(-anvil.pid, "SIGTERM");
      else anvil.kill();
      await Promise.all([iris, solana, vibed, control].map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); })));
    },
  };
}
