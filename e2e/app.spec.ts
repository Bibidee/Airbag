import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildTraderBody } from "../lib/phoenix";

const noOverflow = async (page: any) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test("home explains the product, links work, no horizontal overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Lift your liquidation price before the wick");
  await expect(page.getByText("not a guarantee").first()).toBeVisible();
  await noOverflow(page);
  await page.getByRole("link", { name: "Try the demo", exact: true }).click();
  await expect(page).toHaveURL(/\/demo$/);
});

test("live mode never fakes a purchase: no signing controls for a pasted (read-only) address", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByPlaceholder("Paste a Solana address").fill("6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv");
  await page.getByRole("button", { name: "Inspect" }).click();
  // Real Phoenix account that is NOT eligible for V1: the app must say why instead of showing a position.
  await expect(page.getByText("not eligible for V1")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /Sign purchase|Review order/ })).toHaveCount(0);
});

test("demo: full successful rescue with two separate signatures and credited margin", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("Simulated. No wallet, no funds, no real market.")).toBeVisible();
  await page.getByRole("button", { name: /Buy .* contracts/ }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "SOL -5%" }).click();
  await page.getByRole("button", { name: "Deploy Wicklift" }).click();
  await page.getByRole("button", { name: /Sign sale/ }).click();
  await page.getByRole("button", { name: /Sign deposit/ }).click({ timeout: 15_000 });
  await expect(page.getByText("Margin credited ✓")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Total: alert → margin credited/)).toBeVisible();
  await noOverflow(page);
});

test("demo: too-late scenario ends as a failed rescue, not a success", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("combobox").selectOption("too_late");
  await page.getByRole("button", { name: /Buy .* contracts/ }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "SOL -5%" }).click();
  await page.getByRole("button", { name: "Deploy Wicklift" }).click();
  await page.getByRole("button", { name: /Sign sale/ }).click();
  await page.getByRole("button", { name: /Sign deposit/ }).click({ timeout: 15_000 });
  await expect(page.getByText("Liquidated").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Margin credited ✓")).toHaveCount(0);
});

test("demo: failed sale offers a retry; reset restores a clean state", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("combobox").selectOption("sale_fails");
  await page.getByRole("button", { name: /Buy .* contracts/ }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "SOL -5%" }).click();
  await page.getByRole("button", { name: "Deploy Wicklift" }).click();
  await page.getByRole("button", { name: /Sign sale/ }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByRole("button", { name: /Buy .* contracts/ })).toBeVisible();
});

test("replay: shows every leverage, featured cases incl. empty rules, and caveats", async ({ page }) => {
  await page.goto("/replay");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Did it actually help");
  for (const l of ["3x", "5x", "10x"]) { await page.getByRole("button", { name: l, exact: true }).click(); await expect(page.getByText(/Across all \d+ episodes/)).toBeVisible(); }
  await page.getByRole("tab", { name: "Wicklift arrives too late" }).click();
  await expect(page.locator("#feat").locator("xpath=..")).toContainText(/Rule:/);
  await expect(page.getByText("What this replay cannot tell you")).toBeVisible();
  await noOverflow(page);
});

test("status page probes integrations and states the DFlow limitation honestly", async ({ page }) => {
  await page.goto("/status");
  await expect(page.getByText("Live integration probes")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No real-money transaction has been made", { exact: false })).toBeVisible();
});

test("API input validation and rate-limited proxies reject bad input", async ({ request }) => {
  expect((await request.get("/api/phoenix/trader?authority=not-a-key")).status()).toBe(400);
  expect((await request.get("/api/dflow/order-status?signature=x")).status()).toBe(400);
  // the client can no longer choose arbitrary mints: only a verified KXSOLMINMON ticker + side + wallet + amount are accepted
  expect((await request.get("/api/dflow/order?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1")).status()).toBe(400);
  expect((await request.get("/api/dflow/order?ticker=EVIL-TICKER&side=buy&userPublicKey=6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv&amount=1000000")).status()).toBe(400);
  const rpc = await request.post("/api/rpc", { data: { jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [] } });
  expect(rpc.status()).toBeGreaterThanOrEqual(400);
  const body = await (await request.get("/")).text();
  expect(body).not.toMatch(/api-key=/);
});

/**
 * FIXTURE-BASED (not a live account): the /api/phoenix/trader response is intercepted and replaced with the output of the
 * REAL serializer (buildTraderBody) applied to a real captured Phoenix snapshot made eligible (USDC collateral only).
 * It proves an eligible position renders end to end and that the DTO contains no BigInt. The deployed route's own
 * serialisation is covered by test/trader-route.test.ts and, where an eligible public account exists, `BASE=<url> npx tsx scripts/scan.ts` (read-only, throttled discovery of real public accounts).
 */
test("[fixture] eligible Phoenix position renders: position, liquidation, gauge, and an honest, read-only purchase card", async ({ page }) => {
  const fx = JSON.parse(readFileSync("test/fixtures/trader-one-position.json", "utf8"));
  const sub = fx.snapshot.subaccounts[0]; sub.spotCollaterals = []; sub.collateral = "180000000"; sub.orders = [];
  const body = buildTraderBody(fx, { price: 59.6, isMark: true, at: new Date().toISOString(), ageMs: 400, stale: false, source: "Phoenix mark price" } as any, undefined);
  expect(JSON.stringify(body)).toContain("collateralMicro");
  await page.route("**/api/phoenix/trader**", (r) => r.fulfill({ json: body }));
  await page.route("**/api/jupiter/markets**", (r) => r.fulfill({ json: { provider: "jupiter", tradingActive: true, markets: [], listAgeMs: 0, listStale: false } })); // fixture: no network to Jupiter in this test
  await page.goto("/app");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByPlaceholder("Paste a Solana address").fill("6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv");
  await page.getByRole("button", { name: "Inspect" }).click();
  await expect(page.getByText("Your SOL long")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Liquidation price").first()).toBeVisible();
  await expect(page.getByText("Phoenix's own liquidation price", { exact: true })).toBeVisible();
  await expect(page.getByText("Price shown is Phoenix's mark price")).toBeVisible();
  await expect(page.getByText("Buy protection (Jupiter route)")).toBeVisible();
  await expect(page.getByText("has not yet been run with real funds")).toBeVisible();
  await expect(page.getByRole("button", { name: /Sign purchase|Review order|Sign sale|Sign deposit/ })).toHaveCount(0);
  await expect(page.getByText("not eligible for V1")).toHaveCount(0);
  await expect(page.getByText("Phoenix is unavailable")).toHaveCount(0);
});
