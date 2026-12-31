import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { LEAD_KEY } from "../support/stack";
import { addEvmWallet, chooseAndAgree, control, inspect, latestCode, openAsGuest, signIn } from "./helpers";

/**
 * The awkward half of a payday, in real browser sessions: an expired link, a fee
 * that moves after someone agreed, a refresh while money is moving, repeated
 * provider events, and what ends up public. Run on local stand-ins.
 */
test.describe.configure({ mode: "serial" });

const DATABASE = "postgresql://postgres:postgres@127.0.0.1:54329/spendable";
const run = Date.now();
const boss = `boss-${run}@example.com`;
const ana = { email: `ana-${run}@example.com`, network: "Solana" as const };
const ben = { email: `ben-${run}@example.com`, network: "Base" as const };
let sql: postgres.Sql;
let lead: Page;
let anaPage: Page;
const row = (name: string) => lead.getByTestId(`person-${name}`);

test.beforeAll(async ({ browser }) => {
  sql = postgres(DATABASE, { max: 1 });
  await sql`insert into public.tester_access (email, is_staff) values (${boss}, true)`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await addEvmWallet(context, LEAD_KEY);
  lead = await context.newPage();
});
test.afterAll(async () => {
  await control({ forwardFee: 512_400, holdAttestation: false });
  await sql.end();
});

test("an expired link says so, and a replacement works", async ({ browser }) => {
  await lead.goto("/paydays/new");
  await signIn(lead, boss);
  await lead.getByLabel("What is this for?").fill("Awkward payday");
  await lead.getByLabel("Total in USDC").fill("100");
  await lead.getByRole("button", { name: "Use Test Wallet" }).click();
  for (const [i, [name, who, share]] of ([["Ana", ana, "60"], ["Ben", ben, "40"]] as const).entries()) {
    await lead.getByLabel("Name").nth(i).fill(name);
    await lead.getByLabel("Private email").nth(i).fill(who.email);
    await lead.getByLabel("Share, %").nth(i).fill(share);
  }
  await lead.getByRole("button", { name: "Create payday" }).click();
  await row("Ana").getByRole("button", { name: /Make .* link/ }).click();
  const old = await row("Ana").getByRole("textbox").inputValue();
  await sql`update public.invites set expires_at = now() - interval '1 minute' where allocation_id in (select id from public.allocations where email = ${ana.email})`;

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(old);
  await stranger.getByRole("button", { name: "Open my invitation" }).click();
  await expect(stranger.getByText("This link has expired or was replaced", { exact: false })).toBeVisible();
  await stranger.context().close();
  await lead.reload();
  await expect(row("Ana").getByText("Link expired")).toBeVisible();

  await row("Ana").getByRole("button", { name: "Replace link" }).click();
  anaPage = await openAsGuest(browser, ana, await row("Ana").getByRole("textbox").inputValue());
  await chooseAndAgree(anaPage, "Solana");
  await row("Ben").getByRole("button", { name: /Make .* link/ }).click();
  const benPage = await openAsGuest(browser, ben, await row("Ben").getByRole("textbox").inputValue());
  await chooseAndAgree(benPage, "Base");
});

test("cancelling a link asks first, because it clears what someone chose", async () => {
  await lead.reload();
  await row("Ben").getByRole("button", { name: "Cancel link" }).click();
  await expect(row("Ben").getByText("they’ll have to choose and confirm their wallet again", { exact: false })).toBeVisible();
  await row("Ben").getByRole("button", { name: "Keep it" }).click();
  await lead.reload();
  await expect(row("Ben").getByText("Ready to pay")).toBeVisible();
});

test("someone whose code never came can ask for another, and only the newest works", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/paydays/new");
  const code = page.getByLabel("Code from the email");
  let asked = Date.now();
  await page.getByLabel("Email address").fill(boss);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(code).toBeVisible();
  const first = await latestCode(boss, asked);
  asked = Date.now();
  await page.getByRole("button", { name: "Send a new code" }).click();
  const second = await latestCode(boss, asked);
  await expect(page.getByText("Only the latest one works", { exact: false })).toBeVisible();
  if (first !== second) {
    await code.fill(first);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("That code didn’t work", { exact: false })).toBeVisible();
  }
  await code.fill(second);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("What is this for?")).toBeVisible();
  await page.context().close();
});

test("a higher fee stops the payment until Ana agrees again, and Ben isn’t held up", async () => {
  await control({ forwardFee: 3_000_000 });
  await lead.reload();
  await lead.getByRole("button", { name: "Review payments" }).click();
  await expect(lead.getByText("Ana can’t be paid yet.")).toBeVisible();
  await expect(lead.getByRole("button", { name: /Confirm this payment for 40.00 USDC/ })).toBeEnabled();
  await lead.getByRole("button", { name: "Go back" }).click();
  // Ana’s page is still open. It has to notice by itself and offer the new amount, or every yes would be refused.
  await expect(anaPage.getByText("The delivery fee rose above what they agreed to", { exact: false }).or(anaPage.getByText("The delivery fee went up", { exact: false })).first()).toBeVisible({ timeout: 40_000 });
  await anaPage.getByRole("button", { name: /Agree to receive at least/ }).click();
  await expect(anaPage.getByText("You’re all set")).toBeVisible();
  await lead.reload();
  await expect(lead.getByText("Ready to pay")).toHaveCount(2);
});

test("a refresh while money is moving keeps the truth, and nothing can be sent twice", async () => {
  await control({ holdAttestation: true });
  await lead.getByRole("button", { name: "Review payments" }).click();
  await lead.getByRole("button", { name: /Confirm these 2 payments/ }).click();
  await lead.getByRole("button", { name: "Connect Test Wallet" }).click();
  await lead.getByRole("button", { name: "Allow this amount" }).click();
  await expect(lead.getByText("Permission given", { exact: false })).toBeVisible();
  for (const name of ["Ana", "Ben"]) {
    // Ben’s money leaves, but our server never hears the wallet’s answer.
    if (name === "Ben") await lead.route("**/submitted", (route) => route.abort());
    await lead.getByRole("button", { name: `Pay ${name}` }).click();
    await lead.getByRole("button", { name: "Open wallet to sign" }).click();
    await expect(lead.getByText(`${name}’s payment was sent`, { exact: false })).toBeVisible();
    if (name === "Ben") {
      await expect(lead.getByText("Don’t pay again", { exact: false })).toBeVisible();
      await expect(lead.getByText("Nothing was changed", { exact: false })).toHaveCount(0);
      await lead.unroute("**/submitted");
    }
  }
  await expect(row("Ana").getByRole("list", { name: "Ana’s payment history" })).toContainText("Confirmed on Base", { timeout: 40_000 });
  await anaPage.reload();
  await expect(anaPage.getByRole("heading", { name: "On its way to Solana" })).toBeVisible({ timeout: 40_000 });
  await expect(anaPage.locator("main")).not.toContainText("Nothing has been sent yet");
  await inspect(anaPage, "journey-1-pending");
  await lead.reload();
  await expect(lead.getByRole("button", { name: "Pay Ana" })).toHaveCount(0);
  await control({ holdAttestation: false });
  await expect(lead.getByRole("heading", { name: "Everyone has been paid" })).toBeVisible({ timeout: 60_000 });
  await row("Ana").getByText("Ana’s payment history").first().click();
  await inspect(lead, "journey-2-history");
});

test("a signed event counts once, and a badly signed one not at all", async ({ request }) => {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: "test.ping", livemode: false, created_at: new Date().toISOString(), data: {} });
  const send = (signature: string) => request.post("/api/webhooks/vibed", { data: Buffer.from(body), headers: { "content-type": "application/json", "x-vibed-signature": signature } });
  const good = createHmac("sha256", "local-webhook-secret").update(body).digest("hex");
  expect((await send("0".repeat(64))).status()).toBe(401);
  expect(await (await send(good)).json()).toEqual({ received: true, duplicate: false });
  expect(await (await send(good)).json()).toEqual({ received: true, duplicate: true });
});

test("the proof page shows this staff run only after both sides agree", async ({ page }) => {
  const agree = (email: string) => execFileSync("node_modules/.bin/tsx", ["scripts/pilot-proof.ts", "add", email, "--yes"], { env: { ...process.env, DATABASE_URL: DATABASE }, encoding: "utf8" });
  await page.goto("/verify");
  await expect(page.getByTestId("proof-payment")).toHaveCount(0);
  expect(agree(boss)).toContain("Agreed");
  expect(() => agree(ana.email)).toThrow(); // not a staff account
  await sql`insert into public.tester_access (email, is_staff) values (${ana.email}, true)`;
  expect(agree(ana.email)).toContain("Agreed");
  await page.reload();
  await expect(page.getByTestId("proof-payment")).toHaveCount(1);
  await expect(page.locator("main")).toContainText("Local simulation.");
  await expect(page.locator("main")).not.toContainText(/Ana|Ben|Awkward|@example/);
  await expect(page.locator("a[href*=basescan], a[href*='explorer.solana']")).toHaveCount(0);
  await inspect(page, "journey-3-verify");
});
