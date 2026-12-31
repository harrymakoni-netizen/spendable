import { expect, test, type Browser, type Page } from "@playwright/test";
import { LEAD_KEY } from "../support/stack";
import { addEvmWallet, addSolanaWallet, control, inspect, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const run = Date.now();
const people = [
  { name: "Tari", email: `tari-${run}@example.com`, share: "50", network: "Solana" },
  { name: "Maya", email: `maya-${run}@example.com`, share: "30", network: "Solana" },
  { name: "Leo", email: `leo-${run}@example.com`, share: "20", network: "Base" },
] as const;

let lead: Page;
let wallet: Awaited<ReturnType<typeof addEvmWallet>>;
const guests: Record<string, Page> = {};
const urls: Record<string, string> = {};
const person = (name: string) => lead.getByTestId(`person-${name}`);

async function linkFor(name: string): Promise<string> {
  await person(name).getByRole("button", { name: /Make .* link|Replace link/ }).click();
  return person(name).getByRole("textbox").inputValue();
}

async function openAsGuest(browser: Browser, who: (typeof people)[number], url: string): Promise<Page> {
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

async function chooseAndAgree(page: Page, network: "Base" | "Solana") {
  await expect(page.getByRole("radio", { name: "Base" })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "Solana" })).not.toBeChecked();
  await page.getByRole("radio", { name: network }).check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: /Use Test/ }).click();
  await expect(page.getByText("Confirmed as yours:")).toBeVisible();
  await page.getByRole("button", { name: /Agree to receive at least/ }).click();
  await expect(page.getByText("You’re all set")).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  wallet = await addEvmWallet(context, LEAD_KEY);
  lead = await context.newPage();
});

test("the lead signs in and splits a payday", async () => {
  await lead.goto("/paydays/new");
  await signIn(lead, "lead@example.com");
  await lead.getByLabel("What is this for?").fill("Website redesign");
  await lead.getByLabel("Total in USDC").fill("1200");
  await lead.getByRole("button", { name: "Use Test Wallet" }).click();
  await lead.getByRole("button", { name: "Add a person" }).click();
  for (const [i, p] of people.entries()) {
    await lead.getByLabel("Name").nth(i).fill(p.name);
    await lead.getByLabel("Private email").nth(i).fill(p.email);
    await lead.getByLabel("Share, %").nth(i).fill(i === 2 ? "19" : p.share);
  }
  await expect(lead.getByText("Shares add up to 99%", { exact: false })).toBeVisible();
  await lead.getByLabel("Share, %").nth(2).fill("20");
  await expect(lead.getByText("Everything is allocated.")).toBeVisible();
  await inspect(lead, "live-1-new");
  await lead.getByRole("button", { name: "Create payday" }).click();
  await expect(lead.getByRole("heading", { name: "Website redesign" })).toBeVisible();
  await expect(lead.getByText("Not invited yet")).toHaveCount(3);
});

test("each person gets a private link and decides alone", async ({ browser, request }) => {
  for (const who of people) {
    const url = await linkFor(who.name);
    urls[who.name] = url;
    const preview = await request.get(url); // a chat app fetching a preview
    expect(preview.headers()["referrer-policy"]).toBe("no-referrer");
    await lead.reload();
    await expect(person(who.name).getByText("Invited")).toBeVisible(); // and it isn’t used up
    const page = await openAsGuest(browser, who, url);
    guests[who.name] = page;
    if (who.name === "Maya") await inspect(page, "live-2-claim");
    await chooseAndAgree(page, who.network);
    for (const other of people) if (other.name !== who.name) await expect(page.locator("main")).not.toContainText(other.name);
    await expect(page.locator("main")).not.toContainText("1,200");
  }
  await inspect(guests.Maya!, "live-3-agreed");
  await lead.reload();
  await expect(lead.getByText("Ready to pay")).toHaveCount(3);
});

test("someone with the link but the wrong email gets nowhere", async ({ browser }) => {
  // A second payday for one person, opened by somebody else who was also invited.
  const page = guests.Leo!;
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(`/claim/${"z".repeat(43)}`);
  await other.getByRole("button", { name: "Open my invitation" }).click();
  await expect(other.getByText("This link has expired or was replaced", { exact: false })).toBeVisible();
  const mayaId = new URL(guests.Maya!.url()).searchParams.get("payment")!;
  await page.goto(`/claim/open?payment=${mayaId}`);
  await expect(page.getByRole("heading", { name: "Your payments" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("360");
  await page.getByRole("link", { name: /240/ }).click();
  await expect(page.getByText("You’re all set")).toBeVisible();
  await context.close();
});

test("another approved lead can’t open this payday, its people or its links", async ({ browser }) => {
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/paydays/new");
  await signIn(other, "other-lead@example.com");
  await expect(other.getByRole("heading", { name: "Create a payout" })).toBeVisible();
  await expect(other.locator("main")).not.toContainText("Website redesign");
  const paydayId = lead.url().split("/").at(-1)!;
  await other.goto(`/paydays/${paydayId}`);
  await expect(other.locator("main")).not.toContainText(/Website redesign|Maya|1,200/);
  const headers = { origin: "http://localhost:3102" };
  for (const path of ["check", "review", "approval"]) expect((await other.request.post(`/api/paydays/${paydayId}/${path}`, { data: path === "check" ? { force: false } : {}, headers })).status(), path).toBe(404);
  expect((await other.request.get(`/api/paydays/${paydayId}/export`)).status()).toBe(404);
  const mayaId = new URL(guests.Maya!.url()).searchParams.get("payment")!;
  expect((await other.request.get(`/api/claims/${mayaId}`)).status()).toBe(404);
  // Maya’s own link, opened while signed in as somebody else.
  await other.goto(urls.Maya!);
  await other.getByRole("button", { name: "Open my invitation" }).click();
  await expect(other.getByText("This invitation is for a different email address", { exact: false })).toBeVisible();
  await expect(other.locator("main")).not.toContainText(/360|Maya/);
  await context.close();
});

test("the lead reviews, signs, survives a refusal and a lost reply, and everyone is paid", async () => {
  await lead.getByRole("button", { name: "Review payments" }).click();
  await expect(lead.getByRole("button", { name: /Confirm these 3 payments for 1,200.00 USDC/ })).toBeEnabled();
  await inspect(lead, "live-4-review");
  await lead.getByRole("button", { name: /Confirm these 3 payments/ }).click();
  await lead.getByRole("button", { name: "Connect Test Wallet" }).click();
  await expect(lead.getByText("exactly", { exact: false })).toContainText("960.00");
  await expect(lead.getByRole("button", { name: "Pay Tari" })).toBeDisabled();
  await lead.getByRole("button", { name: "Allow this amount" }).click();
  await expect(lead.getByText("Permission given", { exact: false })).toBeVisible();

  // Leo: refused once, then paid.
  await lead.getByRole("button", { name: "Pay Leo" }).click();
  await expect(lead.getByRole("heading", { name: "Check before you sign" })).toBeVisible();
  wallet.rejectNext = true;
  await lead.getByRole("button", { name: "Open wallet to sign" }).click();
  await expect(lead.getByText("Nothing was sent. You can try this payment again.")).toBeVisible();
  await lead.getByRole("button", { name: "Try Leo again" }).click();
  await lead.getByRole("button", { name: "Open wallet to sign" }).click();
  await expect(lead.getByText("Leo’s payment was sent", { exact: false })).toBeVisible();

  // Tari: Circle is slow.
  await control({ holdAttestation: true });
  await lead.getByRole("button", { name: "Pay Tari" }).click();
  await inspect(lead, "live-5-sign");
  await lead.getByRole("button", { name: "Open wallet to sign" }).click();
  await expect(person("Tari").getByText("Waiting for Circle to approve delivery", { exact: false })).toBeVisible({ timeout: 40_000 });
  await expect(person("Leo").getByText("Received", { exact: true })).toBeVisible({ timeout: 40_000 });

  // Maya: the wallet sends it but fails to say so, and the lead refreshes the page.
  await lead.getByRole("button", { name: "Pay Maya" }).click();
  wallet.loseReplyNext = true;
  await lead.getByRole("button", { name: "Open wallet to sign" }).click();
  await expect(lead.getByText("Don’t pay again until this is clear", { exact: false }).or(person("Maya").getByText("On its way"))).toBeVisible();
  await lead.reload();
  await expect(person("Maya").getByText("On its way")).toBeVisible({ timeout: 40_000 });
  await expect(lead.getByRole("button", { name: "Pay Maya" })).toHaveCount(0);
  await inspect(lead, "live-6-partial");

  await control({ holdAttestation: false });
  await expect(lead.getByRole("heading", { name: "Everyone has been paid" })).toBeVisible({ timeout: 60_000 });
  await lead.waitForTimeout(600);
  await inspect(lead, "live-7-paid");
  await expect(lead.locator("a[href*=basescan], a[href*='explorer.solana']")).toHaveCount(0); // local payments never get explorer links
});

test("Maya sees her receipt and loads a sandbox card the lead can’t see", async () => {
  const maya = guests.Maya!;
  await expect(maya.getByRole("heading", { name: "You’ve received" })).toBeVisible({ timeout: 30_000 });
  await inspect(maya, "live-8-receipt");
  await maya.getByRole("link", { name: "Open the card page" }).click();
  await maya.getByLabel("Amount for the card, in dollars").fill("400");
  await maya.getByRole("button", { name: "Get the exact price" }).click();
  await expect(maya.getByText("more than the payment you received", { exact: false })).toBeVisible();
  await maya.getByLabel("Amount for the card, in dollars").fill("100");
  await maya.getByRole("button", { name: "Get the exact price" }).click();
  await expect(maya.getByText("113.95 USDC")).toBeVisible();
  await inspect(maya, "live-9-order");
  await maya.getByRole("button", { name: "Simulate paying this order" }).click();
  await expect(maya.getByText("$100.00").first()).toBeVisible();
  await maya.getByRole("button", { name: "Test a $12.50 purchase" }).click();
  await expect(maya.getByText("$87.50")).toBeVisible();
  await maya.getByRole("button", { name: "Freeze card" }).click();
  await expect(maya.getByText("Card frozen.")).toBeVisible();
  await maya.getByRole("button", { name: "Test a $12.50 purchase" }).click();
  await expect(maya.getByText("Declined by Vibed: Card is frozen")).toBeVisible();
  await expect(maya.getByText("$87.50")).toBeVisible();
  await inspect(maya, "live-10-card");
  await lead.goto("/card");
  await expect(lead.getByRole("heading", { name: "Get a virtual card" })).toBeVisible();
});

test("activity marks local figures as local and hides small groups", async () => {
  await lead.goto("/impact");
  await expect(lead.getByText("These figures come from local stand-ins", { exact: false })).toBeVisible();
  await expect(lead.getByText("Fewer than 5").first()).toBeVisible();
  await expect(lead.locator("main")).not.toContainText(/Maya|Tari|0x[0-9a-f]{6}/);
  await inspect(lead, "live-11-impact");
});
