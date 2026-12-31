import { expect, test, type Page } from "@playwright/test";
import { inspect } from "./helpers";

const network = (page: Page, name: "Base" | "Solana") => page.getByRole("group", { name: "Where do you want to receive it?" }).getByRole("radio", { name });
const maya = (page: Page) => page.getByRole("region", { name: "Maya’s phone" });
const lead = (page: Page) => page.getByRole("region", { name: "Your screen" });

/** On a phone only one screen shows at a time. On a desktop both do, so this does nothing. */
async function look(page: Page, side: "Maya’s phone" | "Your screen") {
  const link = page.getByRole("button", { name: side, exact: true });
  if (await link.isVisible()) await link.click();
}

/** Anything a judge should never meet: other sites, wallet calls, app errors. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
  page.on("request", (r) => { if (!r.url().startsWith("http://localhost:3101") && !r.url().startsWith("data:")) problems.push(`outside request: ${r.url()}`); });
  page.on("dialog", (d) => problems.push(`dialog: ${d.message()}`));
  return problems;
}

test("a judge can finish the whole example quickly, with no wallet, email or outside call", async ({ page }) => {
  const problems = watch(page);
  const started = Date.now();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pay your team from Base. Let each person choose where to receive it.");
  await page.getByRole("radiogroup", { name: "Where Maya gets paid" }).getByRole("radio", { name: "Solana" }).check();
  await expect(page.getByText("Team receives 1,198.00 USDC")).toBeVisible();
  await page.getByRole("link", { name: "Try a payday" }).last().click();
  await expect(maya(page).getByText("360.00").first()).toBeVisible();
  await expect(page.getByText("Awaiting sender approval.")).toBeVisible();
  await expect(network(page, "Base")).not.toBeChecked();
  await expect(network(page, "Solana")).not.toBeChecked();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByText("Choose Base or Solana to continue.")).toBeVisible();
  await network(page, "Solana").check();
  await page.getByText("$100", { exact: true }).click();
  await expect(page.getByLabel("What this choice gives you")).toContainText("245.05");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByRole("heading", { name: "Your choice is with the sender" })).toBeVisible();

  await look(page, "Your screen");
  await page.getByRole("button", { name: "Pay all three" }).click();
  await expect(page.getByRole("heading", { name: "2 of 3 chose Solana" })).toBeVisible();
  await expect(lead(page)).toContainText("1,198.00");
  await expect(page.locator("a[href*=explorer], a[href*=basescan]")).toHaveCount(0);

  await look(page, "Maya’s phone");
  await expect(maya(page).getByText("Received on Solana", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Put $100 on the card" }).click();
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await expect(page.getByRole("heading", { name: "Your card has $87.50" })).toBeVisible();
  await expect(page.getByLabel("Your money")).toContainText("245.05 USDC");
  await maya(page).getByRole("button", { name: "Freeze" }).click();
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await expect(page.getByText("Declined. The card is frozen", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your card has $87.50" })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(60_000);
  expect(problems).toEqual([]);

  // Second payday reuses the card and skips its price.
  await look(page, "Your screen");
  await page.getByRole("button", { name: "Run the next payday" }).click();
  await look(page, "Maya’s phone");
  await expect(network(page, "Solana")).not.toBeChecked();
  await network(page, "Solana").check();
  await page.getByText("$100", { exact: true }).click();
  await expect(page.getByLabel("What this choice gives you")).toContainText("255.10");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await look(page, "Your screen");
  await page.getByRole("button", { name: "Pay all three" }).click();
  await expect(page.getByRole("heading", { name: "2 of 3 chose Solana" })).toBeVisible();
  await look(page, "Maya’s phone");
  await page.getByRole("button", { name: "Put $100 on the card" }).click();
  await expect(maya(page)).toContainText("You already had the card, so you didn’t pay $10.05 for a new one.");
  await expect(page.getByLabel("Your money")).toContainText("$187.50");
  await expect(page.getByLabel("Your money")).toContainText("255.10 USDC");
});

for (const [name, choice, headline] of [
  ["everyone on Base", "Base", "0 of 3 chose Solana"],
  ["everyone on Solana", "Solana", "3 of 3 chose Solana"],
] as const) {
  test(name, async ({ page }) => {
    await page.goto("/demo");
    await network(page, choice).check();
    await page.getByRole("button", { name: "Save my choice" }).click();
    await look(page, "Your screen");
    await page.getByText("Change the team").click();
    for (const who of ["Tari", "Leo"]) await page.getByRole("radiogroup", { name: `${who}’s network` }).getByRole("radio", { name: choice }).check();
    await page.getByRole("button", { name: "Pay all three" }).click();
    await expect(page.getByRole("heading", { name: headline })).toBeVisible();
    await look(page, "Maya’s phone");
    await expect(maya(page).getByText(`Received on ${choice}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Skip the card" })).toHaveCount(choice === "Base" ? 0 : 1);
  });
}

test("the lead can pay the others while Maya decides, and Maya can change her mind until she’s paid", async ({ page }) => {
  await page.goto("/demo");
  await look(page, "Your screen");
  await expect(page.getByRole("button", { name: "Pay Maya" })).toBeDisabled();
  for (const who of ["Tari", "Leo"]) await lead(page).getByRole("button", { name: `Pay ${who}`, exact: true }).click();
  await expect(lead(page).getByRole("status").filter({ hasText: /^Paid$/ })).toHaveCount(2);
  await look(page, "Maya’s phone");
  await network(page, "Solana").check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: "Change my choice" }).click();
  await network(page, "Base").check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await look(page, "Your screen");
  await lead(page).getByRole("button", { name: "Pay Maya" }).click();
  await expect(page.getByRole("heading", { name: "1 of 3 chose Solana" })).toBeVisible();
});

test("one failed payment doesn’t disturb the others, and progress survives a refresh", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Base").check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await look(page, "Your screen");
  await page.getByLabel("Make Leo’s payment fail the first time").check();
  await page.getByRole("button", { name: "Pay all three" }).click();
  await expect(page.getByText("Failed. No money left your wallet")).toBeVisible();
  await expect(lead(page).getByRole("status").filter({ hasText: /^Paid$/ })).toHaveCount(2);
  await page.reload();
  await look(page, "Your screen");
  await lead(page).getByRole("button", { name: "Retry Leo" }).click();
  await expect(page.getByRole("heading", { name: "1 of 3 chose Solana" })).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(network(page, "Base")).not.toBeChecked();
});

test("unaffordable, tiny and odd card amounts are explained and never block the payment", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Solana").check();
  await page.getByText("Other", { exact: true }).click();
  const amount = page.getByLabel("Amount in dollars");
  for (const [value, message] of [["355", "more than this payment"], ["4", "smallest load"], ["-3", "can’t be negative"], ["5.005", "2 decimal places"], ["abc", "as a number"]] as const) {
    await amount.fill(value);
    await expect(page.locator("#demo-card-problem")).toContainText(message);
  }
  await page.getByText("No card", { exact: true }).click();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByRole("heading", { name: "Your choice is with the sender" })).toBeVisible();
});

test("another split recalculates everything", async ({ page }) => {
  await page.goto("/demo");
  await page.getByText("Change the team").click();
  await page.getByLabel("Tari, %").fill("40");
  await expect(page.getByText("need to reach exactly 100%", { exact: false })).toBeVisible();
  await page.getByLabel("Maya, %").fill("40");
  await page.getByRole("button", { name: "Start again with this split" }).click();
  await look(page, "Maya’s phone");
  await expect(maya(page).getByText("480.00").first()).toBeVisible();
});

test("works from the keyboard", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Base").focus();
  await page.keyboard.press("ArrowDown");
  await expect(network(page, "Solana")).toBeChecked();
  await page.getByRole("button", { name: "Save my choice" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Your choice is with the sender" })).toBeVisible();
});

test("live pages on a demo-only server explain themselves", async ({ page }) => {
  for (const [path, title] of [
    ["/paydays/new", "This site runs the example only"], ["/card", "Test cards aren’t switched on here"],
    [`/claim/${"a".repeat(43)}`, "This invitation can’t be opened here"], ["/claim/open", "This invitation can’t be opened here"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Payouts" })).toHaveCount(0);
    await page.getByRole("link", { name: "How the pilot works" }).click();
    await expect(page.getByText("Not connected yet")).toHaveCount(2);
    await expect(page.getByRole("link", { name: "Create a payout" })).toHaveCount(0);
  }
  expect(await (await page.request.get("/api/health")).json()).toEqual({ ok: true, mode: "demo", environment: null, mainnet: false, features: { example: true, payouts: false, cards: false } });
  expect((await page.request.get("/api/diagnostics")).status()).toBe(503);
  await page.goto("/impact");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nobody has made a real choice yet");
  const response = await page.request.post("/api/paydays", { data: {}, headers: { origin: "http://localhost:3101" } });
  expect(response.status()).toBe(503);
});

test("every demo screen fits and is accessible", async ({ page }, info) => {
  test.skip(info.project.name !== "demo-desktop", "covers all sizes in one pass");
  test.setTimeout(180_000);
  await page.goto("/");
  await inspect(page, "home");
  await page.goto("/impact");
  await inspect(page, "impact-empty");
  await page.goto("/demo");
  await inspect(page, "demo-1-choose");
  await network(page, "Solana").check();
  await page.getByText("$100", { exact: true }).click();
  await inspect(page, "demo-2-card-plan");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await inspect(page, "demo-3-waiting");
  await page.setViewportSize({ width: 390, height: 844 });
  await look(page, "Your screen");
  await inspect(page, "demo-4-lead");
  await page.getByRole("button", { name: "Pay all three" }).click();
  await page.getByRole("heading", { name: "2 of 3 chose Solana" }).waitFor();
  await page.waitForTimeout(700);
  await inspect(page, "demo-5-paid");
  await look(page, "Maya’s phone");
  await inspect(page, "demo-6-received");
  await page.getByRole("button", { name: "Put $100 on the card" }).click();
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await maya(page).getByRole("button", { name: "Freeze" }).click();
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await inspect(page, "demo-7-card");
});
