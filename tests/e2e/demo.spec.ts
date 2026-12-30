import { expect, test, type Page } from "@playwright/test";
import { inspect } from "./helpers";

const network = (page: Page, name: "Base" | "Solana") => page.getByRole("group", { name: "Where do you want to receive it?" }).getByRole("radio", { name });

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
  await page.getByRole("link", { name: "Try a payday" }).first().click();
  await expect(page.getByText("360.00USDC").first()).toBeVisible();
  await expect(page.getByText("Awaiting sender approval.")).toBeVisible();
  await expect(network(page, "Base")).not.toBeChecked();
  await expect(network(page, "Solana")).not.toBeChecked();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByText("Choose Base or Solana to continue.")).toBeVisible();
  await network(page, "Solana").check();
  await page.getByRole("radio", { name: "$100" }).check();
  await expect(page.getByLabel("What this choice gives you")).toContainText("245.05");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: "Simulate all three approvals" }).click();
  await page.getByRole("button", { name: "See the receipt" }).click();
  await expect(page.getByLabel("Payday total")).toContainText("1,198.00");
  await expect(page.locator("a[href*=explorer], a[href*=basescan]")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue as Maya" }).click();
  await page.getByRole("button", { name: "Simulate this card payment" }).click();
  await page.getByRole("button", { name: "Simulate a $12.50 purchase" }).click();
  await expect(page.getByRole("heading", { name: "Your card has $87.50" })).toBeVisible();
  await expect(page.getByText("245.05USDC is still in your wallet")).toBeVisible();
  await page.getByRole("button", { name: "Freeze card" }).click();
  await page.getByRole("button", { name: "Simulate another purchase" }).click();
  await expect(page.getByText("declined because the card is frozen", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your card has $87.50" })).toBeVisible();
  await page.getByRole("button", { name: "See the result" }).click();
  await expect(page.getByRole("heading", { name: "2 of 3 chose Solana" })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(60_000);
  expect(problems).toEqual([]);

  // Second payday reuses the card and skips its price.
  await page.getByRole("button", { name: "Run the next payday with the same card" }).click();
  await expect(network(page, "Solana")).not.toBeChecked();
  await network(page, "Solana").check();
  await page.getByRole("radio", { name: "$100" }).check();
  await expect(page.getByLabel("What this choice gives you")).toContainText("255.10");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: "Simulate all three approvals" }).click();
  await page.getByRole("button", { name: "See the receipt" }).click();
  await page.getByRole("button", { name: "Continue as Maya" }).click();
  await page.getByRole("button", { name: "Simulate this card payment" }).click();
  await page.getByRole("button", { name: "See the result" }).click();
  await expect(page.getByText("saved Maya 10.05USDC this payday", { exact: false })).toBeVisible();
});

for (const [name, tari, maya, leo, headline] of [
  ["everyone on Base", "Base", "Base", "Base", "0 of 3 chose Solana"],
  ["everyone on Solana", "Solana", "Solana", "Solana", "3 of 3 chose Solana"],
] as const) {
  test(name, async ({ page }) => {
    await page.goto("/demo");
    await network(page, maya).check();
    await page.getByRole("button", { name: "Save my choice" }).click();
    await page.getByRole("radiogroup", { name: "Tari’s network" }).getByRole("radio", { name: tari }).check();
    await page.getByRole("radiogroup", { name: "Leo’s network" }).getByRole("radio", { name: leo }).check();
    await page.getByRole("button", { name: "Simulate all three approvals" }).click();
    await page.getByRole("button", { name: "See the receipt" }).click();
    await page.getByRole("button", { name: "Continue as Maya" }).click();
    await page.getByRole("button", { name: maya === "Base" ? "See the result" : "Skip the card" }).click();
    await expect(page.getByRole("heading", { name: headline })).toBeVisible();
  });
}

test("one failed payment doesn’t disturb the others, and progress survives a refresh", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Base").check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByLabel("Make Leo’s payment fail the first time").check();
  await page.getByRole("button", { name: "Simulate all three approvals" }).click();
  await expect(page.getByText("This payment failed. No money left your wallet")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Received$/ })).toHaveCount(2);
  await page.reload();
  await page.getByRole("button", { name: "Try Leo again" }).click();
  await expect(page.getByRole("button", { name: "See the receipt" })).toBeVisible();
  await page.getByRole("button", { name: "Reset example" }).click();
  await expect(network(page, "Base")).not.toBeChecked();
});

test("unaffordable, tiny and odd card amounts are explained and never block the payment", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Solana").check();
  await page.getByRole("radio", { name: "Other" }).check();
  const amount = page.getByLabel("Amount in dollars");
  for (const [value, message] of [["355", "more than this payment"], ["4", "smallest load"], ["-3", "can’t be negative"], ["5.005", "2 decimal places"], ["abc", "as a number"]] as const) {
    await amount.fill(value);
    await expect(page.locator("#card-problem")).toContainText(message);
  }
  await page.getByRole("radio", { name: "No card" }).check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByRole("heading", { name: "Approve three payments" })).toBeVisible();
});

test("another split recalculates everything", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Solana").check();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await page.getByRole("button", { name: "Simulate all three approvals" }).click();
  await page.getByRole("button", { name: "See the receipt" }).click();
  await page.getByRole("button", { name: "Result" }).click();
  await page.getByRole("button", { name: "Try another split" }).click();
  await page.getByLabel("Tari, %").fill("40");
  await expect(page.getByText("need to reach exactly 100%", { exact: false })).toBeVisible();
  await page.getByLabel("Maya, %").fill("40");
  await page.getByRole("button", { name: "Start with this split" }).click();
  await expect(page.getByText("480.00USDC").first()).toBeVisible();
});

test("works from the keyboard", async ({ page }) => {
  await page.goto("/demo");
  await network(page, "Base").focus();
  await page.keyboard.press("ArrowRight");
  await expect(network(page, "Solana")).toBeChecked();
  await page.getByRole("button", { name: "Save my choice" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Approve three payments" })).toBeVisible();
});

test("live pages on a demo-only server explain themselves", async ({ page }) => {
  for (const path of ["/paydays/new", "/card", `/claim/${"a".repeat(43)}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("isn’t open on this site yet");
  }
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
  await page.getByRole("radio", { name: "$100" }).check();
  await page.locator("summary").click();
  await inspect(page, "demo-2-card-plan");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await inspect(page, "demo-3-approve");
  await page.getByRole("button", { name: "Simulate all three approvals" }).click();
  await page.getByRole("button", { name: "See the receipt" }).waitFor();
  await page.waitForTimeout(500);
  await inspect(page, "demo-4-paid");
  await page.getByRole("button", { name: "See the receipt" }).click();
  await inspect(page, "demo-5-receipt");
  await page.getByRole("button", { name: "Continue as Maya" }).click();
  await inspect(page, "demo-6-fund");
  await page.getByRole("button", { name: "Simulate this card payment" }).click();
  await page.getByRole("button", { name: "Simulate a $12.50 purchase" }).click();
  await inspect(page, "demo-7-card");
  await page.getByRole("button", { name: "See the result" }).click();
  await page.getByRole("button", { name: "Try another split" }).click();
  await inspect(page, "demo-8-result");
});
