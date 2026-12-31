import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { getAddressDecoder } from "@solana/kit";
import { createWalletClient, hexToString, http, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

export const SIZES = [360, 390, 768, 1440] as const;

/** Fails on sideways scrolling, small touch targets and accessibility violations. */
export async function inspect(page: Page, name: string) {
  const original = page.viewportSize()!;
  for (const width of SIZES) {
    await page.setViewportSize({ width, height: width < 700 ? 780 : 900 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${name} scrolls sideways at ${width}px`).toBeLessThanOrEqual(0);
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".money, button, h1, h2")]
        .filter((el) => !el.closest("[inert], .sr-only, .slice") && el.offsetParent && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline")
        .map((el) => el.textContent?.slice(0, 40)));
    expect(clipped, `${name} clips text at ${width}px`).toEqual([]);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a, button, input:not([type=radio]):not([type=checkbox]), select, summary")]
        .filter((el) => {
          if (el.closest("[inert]")) return false;
          const box = el.getBoundingClientRect();
          const inline = getComputedStyle(el).display === "inline"; // links inside sentences are exempt
          return box.width > 0 && box.height > 0 && !inline && !el.classList.contains("sr-only") && !el.className.includes("sr-only") && box.height < 43.5;
        })
        .map((el) => `${el.tagName} ${el.textContent?.slice(0, 30)} ${Math.round(el.getBoundingClientRect().height)}px`));
    expect(small, `${name} has small targets at ${width}px`).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize(original);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${name} accessibility`).toEqual([]);
}

export async function latestCode(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    try {
      const lines = readFileSync(".local/outbox.log", "utf8").trim().split("\n").map((l) => JSON.parse(l) as { email: string; code: string; at: string });
      const hit = lines.filter((l) => l.email === email && Date.parse(l.at) >= after).at(-1);
      if (hit) return hit.code;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`No code arrived for ${email}`);
}

export async function signIn(page: Page, email: string) {
  const after = Date.now() - 50;
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code from the email").fill(await latestCode(email, after));
  await page.getByRole("button", { name: "Sign in" }).click();
}

export type EvmControl = { rejectNext: boolean; loseReplyNext: boolean; address: Address };

/** A browser wallet with a real key, talking to the local chain. */
export async function addEvmWallet(context: BrowserContext, key: Hex = generatePrivateKey()): Promise<EvmControl> {
  const account = privateKeyToAccount(key);
  const client = createWalletClient({ account, chain: baseSepolia, transport: http("http://127.0.0.1:8545") });
  const control: EvmControl = { rejectNext: false, loseReplyNext: false, address: account.address };
  await context.exposeFunction("__evm", async (method: string, params: unknown[]) => {
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return { result: [account.address] };
      case "eth_chainId":
        return { result: "0x14a34" };
      case "personal_sign":
        return { result: await account.signMessage({ message: hexToString(params[0] as Hex) }) };
      case "eth_sendTransaction": {
        if (control.rejectNext) {
          control.rejectNext = false;
          return { error: { code: 4001, message: "User rejected the request." } };
        }
        const { to, data } = params[0] as { to: Address; data: Hex };
        const hash = await client.sendTransaction({ to, data });
        if (control.loseReplyNext) {
          control.loseReplyNext = false;
          return { error: { code: -32603, message: "Internal error" } };
        }
        return { result: hash };
      }
      default:
        return { error: { code: 4200, message: `Unsupported ${method}` } };
    }
  });
  await context.addInitScript(() => {
    const provider = {
      async request({ method, params }: { method: string; params?: unknown[] }) {
        const reply = await (window as unknown as { __evm(m: string, p: unknown[]): Promise<{ result?: unknown; error?: { code: number; message: string } }> }).__evm(method, params ?? []);
        if (reply.error) throw Object.assign(new Error(reply.error.message), { code: reply.error.code });
        return reply.result;
      },
    };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "test", name: "Test Wallet", icon: "", rdns: "test" }, provider }) }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  });
  return control;
}

/** A Wallet Standard wallet with a real ed25519 key. */
export async function addSolanaWallet(context: BrowserContext): Promise<string> {
  const { publicKey, privateKey }: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync("ed25519");
  const raw = new Uint8Array(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const address = getAddressDecoder().decode(raw);
  await context.exposeFunction("__solSign", (bytes: number[]) => [...sign(null, Buffer.from(bytes), privateKey)]);
  await context.addInitScript(
    ({ address, key }) => {
      const account = { address, publicKey: new Uint8Array(key), chains: ["solana:devnet"], features: ["solana:signMessage"] };
      const wallet = {
        version: "1.0.0", name: "Test Solana Wallet", icon: "data:image/svg+xml;base64,", chains: ["solana:devnet"], accounts: [account],
        features: {
          "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async ({ message }: { message: Uint8Array }) => [
              { signedMessage: message, signature: new Uint8Array(await (window as unknown as { __solSign(b: number[]): Promise<number[]> }).__solSign([...message])) },
            ],
          },
        },
      };
      const register = (api: { register(w: unknown): void }) => api.register(wallet);
      window.addEventListener("wallet-standard:app-ready", (event) => register((event as CustomEvent).detail));
      window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
    },
    { address, key: [...raw] },
  );
  return address;
}

export async function control(change: Record<string, unknown>) {
  await fetch("http://127.0.0.1:8804/set", { method: "POST", body: JSON.stringify(change) });
}

export async function openAsGuest(browser: Browser, who: { email: string; network: "Base" | "Solana" }, url: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (who.network === "Solana") await addSolanaWallet(context);
  else await addEvmWallet(context);
  const page = await context.newPage();
  await page.goto(url);
  await expect(page.locator("body")).not.toContainText(/USDC on|360|Website|Maya|Tari/); // nothing private before sign-in
  await page.getByRole("button", { name: "Open my invitation" }).click();
  await expect(page).toHaveURL(/\/claim\/open/);
  await signIn(page, who.email);
  await expect(page.getByRole("heading", { name: "You’ve been allocated" })).toBeVisible();
  return page;
}

export async function chooseAndAgree(page: Page, network: "Base" | "Solana") {
  await expect(page.getByRole("radio", { name: "Base" })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "Solana" })).not.toBeChecked();
  await page.getByRole("radio", { name: network }).check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: /Use Test/ }).click();
  await expect(page.getByText("Confirmed as yours:")).toBeVisible();
  await page.getByRole("button", { name: /Agree to receive at least/ }).click();
  await expect(page.getByText("You’re all set")).toBeVisible();
}
