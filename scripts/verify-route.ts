/**
 * Real test-network proof, without the web app.
 *
 *   pnpm verify:route --to <solana wallet> [--amount 1]           price it, send nothing
 *   pnpm verify:route --to <solana wallet> --amount 1 --send      approve, burn, wait, verify
 *   pnpm verify:route --to <solana wallet> --amount 1 --resume <burn hash>
 *   pnpm verify:route --to <base wallet> --network base --amount 1 --send
 *
 * Signing uses VERIFY_BASE_SEPOLIA_KEY from .env.local: a throwaway key for test
 * funds only. A second --send with the same inputs is refused while an earlier
 * burn is unfinished; use --resume.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createWalletClient, http, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { NETWORKS } from "../src/config/networks";
import { loadEnv } from "../src/config/env";
import { formatUsdc, parsePositiveUsdc } from "../src/domain/money";
import { calls, createBaseProvider, parseBaseAddress, type Expectation } from "../src/providers/base";
import { createCircleProvider, forwardingHook } from "../src/providers/circle";
import { addressToBytes32, createSolanaProvider, parseSolanaAddress, usdcAccountFor } from "../src/providers/solana";
import { explain, has, loadLocalEnv, option, ROOT, saveEvidence, stop, wait } from "./lib";

loadLocalEnv();
const config = loadEnv(process.env);
const to = option("--to") ?? stop("Add --to with the receiving wallet.");
const amount = parsePositiveUsdc(option("--amount") ?? "1");
const network = option("--network") === "base" ? "base" : "solana";
const key = process.env.VERIFY_BASE_SEPOLIA_KEY as Hex | undefined;
const base = createBaseProvider({ rpcUrl: config.baseRpcUrl, minConfirmations: 5 });
const circle = createCircleProvider({ baseUrl: config.irisUrl, speed: config.CCTP_SPEED });
const solana = createSolanaProvider({ rpcUrl: config.solanaRpcUrl });
/** Evidence says what it is. A run against local stand-ins can never be saved as a testnet result. */
const label = config.environment === "testnet" ? "verified testnet" : "local simulation";
const local = config.environment !== "testnet";
const baseLink = (hash: string) => (local ? `${hash} (local, not on an explorer)` : NETWORKS.base.explorerTx(hash));
const solanaLink = (signature: string) => (local ? `${signature} (local, not on an explorer)` : NETWORKS.solana.explorerTx(signature));
const pendingFile = path.join(ROOT, ".local", "verify-route-pending.json");

if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) stop("Put a throwaway test key in .env.local as VERIFY_BASE_SEPOLIA_KEY. Don’t use a wallet that holds real funds.");
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(config.baseRpcUrl) });

type Pending = { hash?: Hash; fromBlock: string; expected: Record<string, string | number> };
const encode = (e: Expectation) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])) as Pending["expected"];
const decode = (e: Pending["expected"]) => ({ ...e, amount: BigInt(e.amount!), ...(e.maxFee ? { maxFee: BigInt(e.maxFee) } : {}) }) as unknown as Expectation;

async function main() {
  const state = await base.getAccount(account.address);
  console.info(`Paying wallet ${account.address}\n  ${formatUsdc(state.usdc)} test USDC, ${Number(state.eth) / 1e18} Base Sepolia ETH`);

  let pending: Pending | null = existsSync(pendingFile) ? (JSON.parse(readFileSync(pendingFile, "utf8")) as Pending) : null;
  const resume = option("--resume") as Hash | undefined;
  if (pending && !resume) {
    const found = pending.hash ?? (await base.findMatching(decode(pending.expected), BigInt(pending.fromBlock)))[0]?.txHash;
    stop(found ? `An earlier payment isn’t finished. Run again with --resume ${found}` : `An earlier run stopped before we saw its transaction. Check the wallet, then delete ${path.relative(ROOT, pendingFile)} if nothing was sent.`);
  }

  let expected: Expectation;
  if (resume && pending) {
    expected = decode(pending.expected);
  } else if (network === "base") {
    expected = { kind: "transfer", from: account.address, to: parseBaseAddress(to), amount };
  } else {
    const owner = parseSolanaAddress(to);
    const usdc = await solana.getUsdcAccount(owner);
    if (usdc.exists && !usdc.valid) stop(usdc.problem ?? "That wallet can’t receive USDC.");
    const fees = await circle.getFees(amount, !usdc.exists);
    console.info(`Solana USDC account ${await usdcAccountFor(owner)} (${usdc.exists ? "exists" : "will be opened by Circle"})\n  Fee at most ${formatUsdc(fees.maxFee)}, so at least ${formatUsdc(amount - fees.maxFee)} arrives`);
    if (fees.maxFee >= amount) stop("The fee is more than the amount. Try a larger --amount.");
    expected = {
      kind: "burn", from: account.address, amount, mintRecipient: addressToBytes32(await usdcAccountFor(owner)), maxFee: fees.maxFee,
      minFinalityThreshold: fees.finalityThreshold, hookData: forwardingHook(usdc.exists ? undefined : addressToBytes32(owner)),
    };
  }

  let hash = resume;
  if (!hash) {
    if (!has("--send")) return console.info("\nPriced only. Nothing was sent. Add --send to send test funds.");
    if (state.usdc < amount) stop("Not enough test USDC. Get some at https://faucet.circle.com (Base Sepolia).");
    if (state.eth === 0n) stop("No Base Sepolia ETH for gas. Use a Base Sepolia faucet first.");
    if (expected.kind === "burn" && state.allowance < amount) {
      const approval = calls.approve(amount);
      const approvalHash = await wallet.sendTransaction({ to: approval.to, data: approval.data });
      console.info(`Allowed exactly ${formatUsdc(amount)} USDC: ${approvalHash}`);
      await base.client.waitForTransactionReceipt({ hash: approvalHash });
    }
    pending = { fromBlock: state.block.toString(), expected: encode(expected) };
    mkdirSync(path.dirname(pendingFile), { recursive: true });
    writeFileSync(pendingFile, JSON.stringify(pending));
    const call = calls.for(expected);
    hash = await wallet.sendTransaction({ to: call.to, data: call.data });
    writeFileSync(pendingFile, JSON.stringify({ ...pending, hash }));
    console.info(`Sent on Base Sepolia: ${baseLink(hash)}`);
  }

  for (;;) {
    const check = await base.verifySource(hash, expected);
    if (check.state === "reverted" || check.state === "mismatch") {
      rmSync(pendingFile, { force: true });
      stop(check.state === "reverted" ? "Base rejected the transaction. No USDC moved." : `That transaction doesn’t match: ${check.reason}.`);
    }
    if (check.state === "confirmed") break;
    await wait(2_500);
  }
  console.info("Base transaction checked: right token, sender, recipient and amount.");
  if (expected.kind === "transfer") {
    rmSync(pendingFile, { force: true });
    return console.info(`Saved ${saveEvidence("base-control", { label, environment: config.environment, kind: "base transfer", hash, amount, explorer: baseLink(hash) })}`);
  }

  const owner = parseSolanaAddress(to);
  const started = Date.now();
  for (;;) {
    if (Date.now() - started > 30 * 60_000) stop(`Still waiting after 30 minutes. The burn is safe. Run again with --resume ${hash}`);
    const reply = await circle.getMessage(hash).catch((error: unknown) => { console.info(`  Circle: ${explain(error)}`); return null; });
    if (!reply || reply.state === "waiting") { process.stdout.write("."); await wait(4_000); continue; }
    const net = reply.message.burn.amount - reply.message.burn.feeExecuted;
    const destination = reply.destinationTx ?? (await solana.findMintByNonce(reply.message.nonce));
    if (!destination) {
      if (reply.forward === "failed") stop(`Circle approved this but couldn’t deliver it. Finish with: pnpm verify:finish-mint --burn ${hash}`);
      process.stdout.write("+");
      await wait(4_000);
      continue;
    }
    const mint = await solana.verifyMint(destination, { owner, usdcAccount: await usdcAccountFor(owner), amount: net, nonce: reply.message.nonce });
    if (mint.state === "failed" || mint.state === "mismatch") stop(`The Solana delivery needs a look: ${mint.state === "mismatch" ? mint.reason : "it failed"}. ${solanaLink(destination)}`);
    if (mint.state !== "finalized") { await wait(4_000); continue; }
    rmSync(pendingFile, { force: true });
    console.info(`\nReceived ${formatUsdc(mint.amount)} USDC on Solana devnet, finalised: ${solanaLink(destination)}`);
    return console.info(`Saved ${saveEvidence("base-to-solana", {
      label, environment: config.environment, kind: "cctp v2 with forwarding", sourceHash: hash, destinationSignature: destination, gross: expected.amount, net: mint.amount, fee: expected.amount - mint.amount,
      nonce: reply.message.nonce, seconds: Math.round((Date.now() - started) / 1000), explorers: [baseLink(hash), solanaLink(destination)],
    })}`);
  }
}
main().then(() => process.exit(0), (error: unknown) => stop(explain(error)));
