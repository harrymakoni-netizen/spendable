/**
 * Finishes a Solana delivery that Circle’s forwarder didn’t complete.
 *   pnpm verify:finish-mint --burn <base hash>           simulate only
 *   pnpm verify:finish-mint --burn <base hash> --send    send with a devnet fee payer
 *
 * Needs VERIFY_SOLANA_KEYPAIR in .env.local: the path to a throwaway devnet
 * keypair file with a little devnet SOL. It pays fees and never receives the USDC.
 * The recipient’s USDC account must already exist.
 */
import { readFileSync } from "node:fs";
import {
  appendTransactionMessageInstruction, createKeyPairSignerFromBytes, createTransactionMessage, getBase64EncodedWireTransaction, getSignatureFromTransaction, pipe,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
} from "@solana/kit";
import { NETWORKS } from "../src/config/networks";
import { loadEnv } from "../src/config/env";
import { createCircleProvider } from "../src/providers/circle";
import { buildReceiveMessageInstruction, createSolanaProvider } from "../src/providers/solana";
import { explain, has, loadLocalEnv, option, stop } from "./lib";

loadLocalEnv();
const config = loadEnv(process.env);
const burn = option("--burn") ?? stop("Add --burn with the Base transaction hash.");
const file = process.env.VERIFY_SOLANA_KEYPAIR ?? stop("Set VERIFY_SOLANA_KEYPAIR to a throwaway devnet keypair file.");

async function main() {
  const solana = createSolanaProvider({ rpcUrl: config.solanaRpcUrl });
  const reply = await createCircleProvider({ baseUrl: config.irisUrl, speed: config.CCTP_SPEED }).getMessage(burn);
  if (reply.state !== "attested") stop("Circle hasn’t approved this transfer yet. Try again later.");
  const done = await solana.findMintByNonce(reply.message.nonce);
  if (done) return console.info(`Already delivered: ${NETWORKS.solana.explorerTx(done)}`);
  const signer = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(readFileSync(file, "utf8")) as number[]));
  const instruction = await buildReceiveMessageInstruction({
    payer: signer.address, message: reply.raw, attestation: reply.attestation, feeRecipient: await solana.getTokenMessengerFeeRecipient(),
  });
  const { value: blockhash } = await solana.rpc.getLatestBlockhash().send();
  const signed = await signTransactionMessageWithSigners(
    pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(signer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
      (m) => appendTransactionMessageInstruction(instruction, m),
    ),
  );
  const wire = getBase64EncodedWireTransaction(signed);
  const { value: simulated } = await solana.rpc.simulateTransaction(wire, { encoding: "base64" }).send();
  if (simulated.err) stop(`Simulation failed, so nothing was sent:\n${(simulated.logs ?? []).slice(-6).join("\n")}`);
  if (!has("--send")) return console.info("Simulation passed. Add --send to deliver it.");
  await solana.rpc.sendTransaction(wire, { encoding: "base64" }).send();
  console.info(`Sent: ${NETWORKS.solana.explorerTx(getSignatureFromTransaction(signed))}\nThe app will pick this up on its next check.`);
}
main().then(() => process.exit(0), (error: unknown) => stop(explain(error)));
