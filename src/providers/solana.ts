import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import {
  AccountRole,
  address,
  createSolanaRpc,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  isAddress,
  signature as toSignature,
  type Address,
  type Instruction,
} from "@solana/kit";
import { bytesToHex, hexToBytes, type Hex } from "viem";
import { NETWORKS } from "@/config/networks";
import { parseCctpMessage } from "./circle";

const USDC = address(NETWORKS.solana.usdc);
const TRANSMITTER = address(NETWORKS.solana.messageTransmitterV2);
const MESSENGER = address(NETWORKS.solana.tokenMessengerMinterV2);
const SYSTEM_PROGRAM = address("11111111111111111111111111111111");

const encoder = getAddressEncoder();
const decoder = getAddressDecoder();

export function addressToBytes(value: Address): Uint8Array {
  return new Uint8Array(encoder.encode(value));
}
export function addressToBytes32(value: Address): Hex {
  return bytesToHex(addressToBytes(value));
}
export function bytes32ToAddress(value: Hex): Address {
  return decoder.decode(hexToBytes(value));
}

export function parseSolanaAddress(input: string): Address {
  const text = input.trim();
  if (!isAddress(text)) throw new Error("That isn’t a valid Solana address.");
  if (text === USDC || text === TRANSMITTER || text === MESSENGER || text === SYSTEM_PROGRAM || text === TOKEN_PROGRAM_ADDRESS) {
    throw new Error("That is a program or token, not a wallet.");
  }
  return text;
}

/** The recipient’s USDC account. Payments go here, never to the raw wallet address. */
export async function usdcAccountFor(owner: Address): Promise<Address> {
  const [account] = await findAssociatedTokenPda({ owner, mint: USDC, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return account;
}

/** Ed25519 check of a wallet’s signature over the exact challenge text. */
export function verifySolanaSignature(owner: Address, message: string, signatureBytes: Uint8Array): boolean {
  if (signatureBytes.length !== 64) return false;
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(addressToBytes(owner))]);
  try {
    const key = createPublicKey({ key: spki, format: "der", type: "spki" });
    return verifySignature(null, Buffer.from(message, "utf8"), key, signatureBytes);
  } catch {
    return false;
  }
}

export async function usedNonceAccount(nonce: Hex): Promise<Address> {
  const [account] = await getProgramDerivedAddress({
    programAddress: TRANSMITTER,
    seeds: ["used_nonce", hexToBytes(nonce)],
  });
  return account;
}

export type MintExpectation = {
  owner: Address;
  usdcAccount: Address;
  /** Net amount computed from the attested message: amount − feeExecuted. */
  amount: bigint;
  nonce: Hex;
};

export type MintCheck =
  | { state: "not_found" }
  | { state: "failed" }
  | { state: "mismatch"; reason: string }
  | { state: "confirming" }
  | { state: "finalized"; slot: bigint; amount: bigint };

type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };

export type UsdcAccountState =
  | { exists: false }
  | { exists: true; valid: boolean; problem?: string; amount: bigint };

export type SolanaProvider = ReturnType<typeof createSolanaProvider>;

export function createSolanaProvider(options: { rpcUrl: string }) {
  const rpc = createSolanaRpc(options.rpcUrl);

  return {
    rpc,

    async getUsdcAccount(owner: Address): Promise<UsdcAccountState> {
      const account = await usdcAccountFor(owner);
      const { value } = await rpc.getAccountInfo(account, { encoding: "jsonParsed", commitment: "confirmed" }).send();
      if (!value) return { exists: false };
      const data = value.data as { parsed?: { type?: string; info?: Record<string, unknown> } };
      const info = data.parsed?.info as
        | { mint?: string; owner?: string; state?: string; tokenAmount?: { amount: string; decimals: number } }
        | undefined;
      const problem =
        value.owner !== TOKEN_PROGRAM_ADDRESS || data.parsed?.type !== "account"
          ? "This address isn’t a USDC account."
          : info?.mint !== USDC
            ? "This account holds a different token."
            : info?.owner !== owner
              ? "This USDC account belongs to someone else."
              : info?.tokenAmount?.decimals !== NETWORKS.solana.usdcDecimals
                ? "This token has the wrong number of decimals."
                : info?.state === "frozen"
                  ? "This USDC account is frozen."
                  : undefined;
      return { exists: true, valid: !problem, problem, amount: BigInt(info?.tokenAmount?.amount ?? "0") };
    },

    /**
     * Confirms a mint landed. The transaction has to succeed, use Circle’s
     * transmitter with this message’s nonce, and raise this person’s USDC by
     * exactly the attested net amount.
     */
    async verifyMint(txSignature: string, expected: MintExpectation): Promise<MintCheck> {
      const load = (commitment: "confirmed" | "finalized") =>
        rpc
          .getTransaction(toSignature(txSignature), {
            commitment,
            encoding: "jsonParsed",
            maxSupportedTransactionVersion: 0,
          })
          .send();
      const finalized = await load("finalized");
      const tx = finalized ?? (await load("confirmed"));
      if (!tx) return { state: "not_found" };
      if (!tx.meta || tx.meta.err !== null) return { state: "failed" };

      const keys = (tx.transaction.message.accountKeys as readonly (string | { pubkey: string })[]).map((key) =>
        typeof key === "string" ? key : key.pubkey,
      );
      if (!keys.includes(TRANSMITTER)) return { state: "mismatch", reason: "not a Circle mint" };
      if (!keys.includes(await usedNonceAccount(expected.nonce))) return { state: "mismatch", reason: "a different transfer" };

      const balanceOf = (list: readonly TokenBalance[] | undefined) =>
        list?.find((entry) => keys[entry.accountIndex] === expected.usdcAccount);
      const post = balanceOf(tx.meta.postTokenBalances as unknown as TokenBalance[] | undefined);
      const pre = balanceOf(tx.meta.preTokenBalances as unknown as TokenBalance[] | undefined);
      if (!post) return { state: "mismatch", reason: "wrong recipient" };
      if (post.mint !== USDC) return { state: "mismatch", reason: "wrong token" };
      if (post.owner !== undefined && post.owner !== expected.owner) return { state: "mismatch", reason: "wrong recipient" };
      const received = BigInt(post.uiTokenAmount.amount) - BigInt(pre?.uiTokenAmount.amount ?? "0");
      if (received !== expected.amount) return { state: "mismatch", reason: "wrong amount" };
      if (!finalized) return { state: "confirming" };
      return { state: "finalized", slot: BigInt(finalized.slot), amount: received };
    },

    /** Finds a delivery by its one-time nonce account, whoever submitted it. */
    async findMintByNonce(nonce: Hex): Promise<string | null> {
      const signatures = await rpc
        .getSignaturesForAddress(await usedNonceAccount(nonce), { limit: 5, commitment: "confirmed" })
        .send();
      return signatures.find((entry) => entry.err === null)?.signature ?? null;
    },

    async getTokenMessengerFeeRecipient(): Promise<Address> {
      const messenger = await pda(MESSENGER, ["token_messenger"]);
      const { value } = await rpc.getAccountInfo(messenger, { encoding: "base64" }).send();
      if (!value) throw new Error("Circle’s token messenger account was not found on this cluster.");
      const bytes = Buffer.from((value.data as unknown as [string, string])[0], "base64");
      // discriminator 8, denylister 32, owner 32, pending_owner 32, message_body_version 4, authority_bump 1, fee_recipient 32
      return decoder.decode(bytes.subarray(109, 141));
    },
  };
}

async function pda(programAddress: Address, seeds: (string | Uint8Array)[]): Promise<Address> {
  const [account] = await getProgramDerivedAddress({ programAddress, seeds });
  return account;
}

/**
 * Manual completion for when Circle’s forwarder does not deliver. Anyone can
 * submit it because the burn sets no destination caller, and the program only
 * accepts each message once, so it can’t pay twice.
 *
 * Account order follows receive_message.rs and handle_receive_finalized_message.rs
 * in circlefin/solana-cctp-contracts.
 */
export async function buildReceiveMessageInstruction(input: {
  payer: Address;
  message: Hex;
  attestation: Hex;
  feeRecipient: Address;
}): Promise<Instruction> {
  const parsed = parseCctpMessage(input.message);
  const domain = String(parsed.sourceDomain);
  const usdcBytes = addressToBytes(USDC);
  const remoteToken = hexToBytes(parsed.burn.burnToken);
  const readonly = (account: Address) => ({ address: account, role: AccountRole.READONLY });
  const writable = (account: Address) => ({ address: account, role: AccountRole.WRITABLE });

  const messageBytes = hexToBytes(input.message);
  const attestationBytes = hexToBytes(input.attestation);
  const u32 = (value: number) => {
    const buffer = Buffer.alloc(4);
    buffer.writeUInt32LE(value);
    return buffer;
  };
  const discriminator = createHash("sha256").update("global:receive_message").digest().subarray(0, 8);

  return {
    programAddress: TRANSMITTER,
    accounts: [
      { address: input.payer, role: AccountRole.WRITABLE_SIGNER },
      { address: input.payer, role: AccountRole.READONLY_SIGNER },
      readonly(await pda(TRANSMITTER, ["message_transmitter_authority", addressToBytes(MESSENGER)])),
      readonly(await pda(TRANSMITTER, ["message_transmitter"])),
      writable(await usedNonceAccount(parsed.nonce)),
      readonly(MESSENGER),
      readonly(SYSTEM_PROGRAM),
      readonly(await pda(TRANSMITTER, ["__event_authority"])),
      readonly(TRANSMITTER),
      // Passed through to TokenMessengerMinterV2
      readonly(await pda(MESSENGER, ["token_messenger"])),
      readonly(await pda(MESSENGER, ["remote_token_messenger", domain])),
      writable(await pda(MESSENGER, ["token_minter"])),
      writable(await pda(MESSENGER, ["local_token", usdcBytes])),
      readonly(await pda(MESSENGER, ["token_pair", domain, remoteToken])),
      writable(await usdcAccountFor(input.feeRecipient)),
      writable(bytes32ToAddress(parsed.burn.mintRecipient)),
      writable(await pda(MESSENGER, ["custody", usdcBytes])),
      readonly(TOKEN_PROGRAM_ADDRESS),
      readonly(await pda(MESSENGER, ["__event_authority"])),
      readonly(MESSENGER),
    ],
    data: new Uint8Array(
      Buffer.concat([
        discriminator,
        u32(messageBytes.length),
        Buffer.from(messageBytes),
        u32(attestationBytes.length),
        Buffer.from(attestationBytes),
      ]),
    ),
  };
}
