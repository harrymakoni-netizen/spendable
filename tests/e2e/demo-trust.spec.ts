import { expect, test, type Page } from "@playwright/test";

/** Regression tests for the independent review of 31 December 2026. The clock is held, so every passing state can be read. */

const region = (page: Page, name: "Maya’s phone" | "Your screen") => page.locator(`section[aria-label="${name}"]`);
const maya = (page: Page) => region(page, "Maya’s phone");
const lead = (page: Page) => region(page, "Your screen");
const pay = (page: Page, name: string) => lead(page).getByRole("button", { name, exact: true });

async function start(page: Page, options: { card?: boolean; leoFails?: boolean } = {}) {
  await page.clock.install();
  await page.goto("/demo");
  if (options.leoFails) await page.getByLabel("Make Leo’s payment fail the first time").check();
  await maya(page).getByRole("radio", { name: "Solana" }).check();
  if (options.card) await maya(page).getByText("$100", { exact: true }).click();
  await maya(page).getByRole("button", { name: "Save my choice" }).click();
}

test("1. a payment is never described as both on its way and not sent", async ({ page }) => {
  await start(page);
  await expect(maya(page)).toContainText("Nothing has been sent yet");
  await pay(page, "Pay all three").click();
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const text = (await maya(page).innerText()).replace(/\s+/g, " ");
    const moving = /on its way|(?<!nothing )has been sent|was sent/i.test(text);
    const unsent = /nothing has been sent/i.test(text);
    expect(moving && unsent, `contradiction: ${text.slice(0, 160)}`).toBe(false);
    seen.add(await maya(page).getByRole("heading", { level: 1 }).innerText());
    await page.clock.runFor(100);
  }
  await expect(maya(page)).toContainText("Received on Solana");
  expect([...seen].length, [...seen].join(" / ")).toBeGreaterThanOrEqual(4); // asked, signing, sent, delivering, received
});

test("2. the sender’s screen never shows anything about Maya’s card", async ({ page }) => {
  await start(page, { card: true });
  const clean = async (when: string) => expect(await lead(page).innerHTML(), when).not.toMatch(/\bcard\b|13\.95|87\.50|245\.05|frozen/i);
  await clean("after she chose");
  await pay(page, "Pay all three").click();
  await page.clock.runFor(8_000);
  await clean("after she was paid");
  await maya(page).getByRole("button", { name: "Put $100 on the card" }).click();
  await clean("after she loaded it");
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await maya(page).getByRole("button", { name: "Freeze", exact: true }).click();
  await clean("after she spent and froze it");
});

test("3. Maya sees what she loaded, what’s on the card now and what’s in her wallet as three figures", async ({ page }) => {
  await start(page, { card: true });
  await pay(page, "Pay all three").click();
  await page.clock.runFor(8_000);
  await maya(page).getByRole("button", { name: "Put $100 on the card" }).click();
  const figures = maya(page).getByLabel("Your money");
  await expect(figures).toContainText(/Loaded this payday\s*\$100\.00/);
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await maya(page).getByRole("button", { name: "Freeze", exact: true }).click();
  await maya(page).getByRole("button", { name: "Spend $12.50" }).click();
  await expect(maya(page).getByLabel("Card activity")).toContainText("declined");
  await expect(figures).toContainText(/Loaded this payday\s*\$100\.00/);
  await expect(figures).toContainText(/On the card now\s*\$87\.50/);
  await expect(figures).toContainText(/In your wallet\s*245\.05 USDC/);
});

test("4. Leo’s failure is retried alone, and only money that arrived is counted", async ({ page }) => {
  await start(page, { leoFails: true });
  await pay(page, "Pay all three").click();
  await page.clock.runFor(8_000);
  await expect(lead(page).getByTestId("row-leo")).toContainText("Failed");
  await expect(lead(page).getByLabel("Paid so far")).toContainText("958.00"); // 599 + 359, without Leo’s 240
  await expect(pay(page, "Pay Tari")).toHaveCount(0);
  await expect(pay(page, "Pay Maya")).toHaveCount(0);
  await pay(page, "Retry Leo").click();
  await page.clock.runFor(8_000);
  await expect(lead(page)).toContainText("1,198.00");
  await expect(lead(page).getByRole("heading", { name: "2 of 3 chose Solana" })).toBeVisible();
});

test("4b. starting over cancels payments that were still moving", async ({ page }) => {
  await start(page);
  await pay(page, "Pay all three").click();
  await page.clock.runFor(300);
  await page.getByRole("button", { name: "Start over" }).click();
  // Same three payments again, straight away: an old timer must not finish a new payment early.
  await maya(page).getByRole("radio", { name: "Solana" }).check();
  await maya(page).getByRole("button", { name: "Save my choice" }).click();
  await page.clock.runFor(10_000);
  await expect(lead(page).getByTestId("row-tari")).toContainText("Ready to pay");
  await expect(lead(page).getByTestId("row-maya")).toContainText("Ready to pay");
});
