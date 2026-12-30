import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  parseAbi,
  parseAbiItem,
  zeroHash,
  type Address,
  type Hash,
  type Hex,
  type Log,
} from "viem";
import { NETWORKS } from "@/config/networks";

export const erc20Abi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

/** Circle TokenMessengerV2, from circlefin/evm-cctp-contracts src/v2. */
export const tokenMessengerAbi = parseAbi([
  "function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)",
  "event DepositForBurn(address indexed burnToken, uint256 amount, address indexed depositor, bytes32 mintRecipient, uint32 destinationDomain, bytes32 destinationTokenMessenger, bytes32 destinationCaller, uint256 maxFee, uint32 indexed minFinalityThreshold, bytes hookData)",
]);

const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const burnEvent = tokenMessengerAbi[1];

const USDC = NETWORKS.base.usdc as Address;
const MESSENGER = NETWORKS.base.tokenMessengerV2 as Address;

export type PreparedCall = { to: Address; data: Hex; value: "0x0"; chainId: number };

export type TransferExpectation = { kind: "transfer"; from: Address; to: Address; amount: bigint };
export type BurnExpectation = {
  kind: "burn";
  from: Address;
  amount: bigint;
  mintRecipient: Hex;
  maxFee: bigint;
  minFinalityThreshold: number;
  hookData: Hex;
};
export type Expectation = TransferExpectation | BurnExpectation;

export type SourceReceipt = { txHash: Hash; logIndex: number; blockNumber: bigint; confirmations: bigint };
export type SourceCheck =
  | { state: "not_found" }
  | { state: "reverted" }
  | { state: "mismatch"; reason: string }
  | { state: "confirming"; receipt: SourceReceipt }
  | { state: "confirmed"; receipt: SourceReceipt };

export class WrongNetworkError extends Error {}

export function parseBaseAddress(input: string): Address {
  const text = input.trim();
  if (!isAddress(text, { strict: false })) throw new Error("That isn’t a valid Base address.");
  // Mixed case means a checksum was supplied, so it has to be right.
  if (/[a-f]/.test(text.slice(2)) && /[A-F]/.test(text.slice(2)) && !isAddress(text, { strict: true })) {
    throw new Error("That Base address has a typo. Copy it again from your wallet.");
  }
  const address = getAddress(text);
  if (/^0x0{40}$/i.test(address)) throw new Error("That isn’t a wallet address.");
  if (isAddressEqual(address, USDC) || isAddressEqual(address, MESSENGER)) {
    throw new Error("That is a token contract, not a wallet.");
  }
  return address;
}

export const calls = {
  approve(amount: bigint): PreparedCall {
    return {
      to: USDC,
      value: "0x0",
      chainId: NETWORKS.base.chainId,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [MESSENGER, amount] }),
    };
  },
  transfer(expected: TransferExpectation): PreparedCall {
    return {
      to: USDC,
      value: "0x0",
      chainId: NETWORKS.base.chainId,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [expected.to, expected.amount] }),
    };
  },
  burn(expected: BurnExpectation): PreparedCall {
    return {
      to: MESSENGER,
      value: "0x0",
      chainId: NETWORKS.base.chainId,
      data: encodeFunctionData({
        abi: tokenMessengerAbi,
        functionName: "depositForBurnWithHook",
        args: [
          expected.amount,
          NETWORKS.solana.cctpDomain,
          expected.mintRecipient,
          USDC,
          zeroHash,
          expected.maxFee,
          expected.minFinalityThreshold,
          expected.hookData,
        ],
      }),
    };
  },
  for(expected: Expectation): PreparedCall {
    return expected.kind === "transfer" ? calls.transfer(expected) : calls.burn(expected);
  },
};

function matchLog(expected: Expectation, log: Log): string | null {
  try {
    if (expected.kind === "transfer") {
      if (!isAddressEqual(log.address, USDC)) return "wrong token";
      const event = decodeEventLog({ abi: erc20Abi, eventName: "Transfer", topics: log.topics, data: log.data });
      if (!isAddressEqual(event.args.from, expected.from)) return "wrong sender";
      if (!isAddressEqual(event.args.to, expected.to)) return "wrong recipient";
      if (event.args.value !== expected.amount) return "wrong amount";
      return null;
    }
    if (!isAddressEqual(log.address, MESSENGER)) return "wrong contract";
    const { args } = decodeEventLog({
      abi: tokenMessengerAbi,
      eventName: "DepositForBurn",
      topics: log.topics,
      data: log.data,
    });
    if (!isAddressEqual(args.burnToken, USDC)) return "wrong token";
    if (!isAddressEqual(args.depositor, expected.from)) return "wrong sender";
    if (args.destinationDomain !== NETWORKS.solana.cctpDomain) return "wrong destination network";
    if (args.mintRecipient.toLowerCase() !== expected.mintRecipient.toLowerCase()) return "wrong recipient";
    if (args.amount !== expected.amount) return "wrong amount";
    if (args.maxFee !== expected.maxFee) return "wrong fee limit";
    if (args.minFinalityThreshold !== expected.minFinalityThreshold) return "wrong transfer speed";
    if (args.destinationCaller !== zeroHash) return "restricted delivery";
    if (args.hookData.toLowerCase() !== expected.hookData.toLowerCase()) return "wrong delivery instructions";
    return null;
  } catch {
    return "unrelated event";
  }
}

export type BaseProvider = ReturnType<typeof createBaseProvider>;

export function createBaseProvider(options: { rpcUrl: string; minConfirmations: number }) {
  const client = createPublicClient({ transport: http(options.rpcUrl, { retryCount: 2, timeout: 12_000 }) });
  let chainChecked = false;

  async function assertChain() {
    if (chainChecked) return;
    const id = await client.getChainId();
    if (id !== NETWORKS.base.chainId) {
      throw new WrongNetworkError(`The Base RPC is on chain ${id}, not Base Sepolia (${NETWORKS.base.chainId}).`);
    }
    chainChecked = true;
  }

  return {
    client,

    async getAccount(address: Address) {
      await assertChain();
      const [eth, usdc, allowance, latestNonce, pendingNonce, block] = await Promise.all([
        client.getBalance({ address }),
        client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
        client.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, MESSENGER] }),
        client.getTransactionCount({ address, blockTag: "latest" }),
        client.getTransactionCount({ address, blockTag: "pending" }),
        client.getBlockNumber({ cacheTime: 0 }),
      ]);
      return { eth, usdc, allowance, latestNonce, pendingNonce, block };
    },

    /** Upper-bound gas in wei for a set of calls, using typical gas when a call can’t be simulated yet. */
    async estimateGasBudget(counts: { approvals: number; transfers: number; burns: number }): Promise<bigint> {
      await assertChain();
      const fees = await client.estimateFeesPerGas().catch(async () => ({ maxFeePerGas: await client.getGasPrice() }));
      const gas = BigInt(counts.approvals) * 60_000n + BigInt(counts.transfers) * 70_000n + BigInt(counts.burns) * 230_000n;
      const perGas = fees.maxFeePerGas ?? 0n;
      return (gas * perGas * 13n) / 10n;
    },

    async isContract(address: Address): Promise<boolean> {
      await assertChain();
      const code = await client.getCode({ address });
      return Boolean(code && code !== "0x");
    },

    async verifySource(txHash: Hash, expected: Expectation): Promise<SourceCheck> {
      await assertChain();
      const receipt = await client.getTransactionReceipt({ hash: txHash }).catch((error: unknown) => {
        if (error instanceof Error && error.name === "TransactionReceiptNotFoundError") return null;
        throw error;
      });
      if (!receipt) return { state: "not_found" };
      if (receipt.status !== "success") return { state: "reverted" };
      let closest = "no matching payment in that transaction";
      for (const log of receipt.logs) {
        const reason = matchLog(expected, log);
        if (reason === null) {
          const head = await client.getBlockNumber({ cacheTime: 0 });
          const confirmations = head - receipt.blockNumber + 1n;
          const found: SourceReceipt = {
            txHash: receipt.transactionHash,
            logIndex: log.logIndex,
            blockNumber: receipt.blockNumber,
            confirmations,
          };
          return { state: confirmations >= BigInt(options.minConfirmations) ? "confirmed" : "confirming", receipt: found };
        }
        if (reason !== "unrelated event") closest = reason;
      }
      return { state: "mismatch", reason: closest };
    },

    /** Finds payments that match exactly, for when the browser never told us the hash. */
    async findMatching(expected: Expectation, fromBlock: bigint): Promise<{ txHash: Hash; logIndex: number }[]> {
      await assertChain();
      const head = await client.getBlockNumber({ cacheTime: 0 });
      const found: { txHash: Hash; logIndex: number }[] = [];
      const step = 1_900n; // Public RPCs cap eth_getLogs ranges.
      for (let start = fromBlock; start <= head; start += step) {
        const end = start + step - 1n > head ? head : start + step - 1n;
        const logs =
          expected.kind === "transfer"
            ? await client.getLogs({
                address: USDC,
                event: transferEvent,
                args: { from: expected.from, to: expected.to },
                fromBlock: start,
                toBlock: end,
              })
            : await client.getLogs({
                address: MESSENGER,
                event: burnEvent,
                args: { burnToken: USDC, depositor: expected.from },
                fromBlock: start,
                toBlock: end,
              });
        for (const log of logs) {
          if (matchLog(expected, log as Log) === null && log.transactionHash !== null) {
            found.push({ txHash: log.transactionHash, logIndex: log.logIndex! });
          }
        }
      }
      return found;
    },
  };
}
