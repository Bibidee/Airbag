import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildTraderBody } from "../lib/phoenix";

/**
 * FIXTURE-BASED, NOT MAINNET EVIDENCE. A mock Wallet Standard wallet is injected and every /api/* call the signing UI makes is
 * intercepted with canned responses. These tests prove the UI's handling of the workflow (order of steps, binding of amounts to
 * the sale, refusal to count unrelated wallet funds, no automatic retry, no duplicate deposit, honest failure messages).
 * They are not a Jupiter fill, a Phoenix credit, or a transaction signature.
 */
const A = "A".repeat(43), B = "B".repeat(43), DS = "6".repeat(88);
const OWNER = "6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv";
const ORDER = "11111111111111111111111111111112";
const SIG = "5".repeat(88);
const TX = Buffer.from(new Uint8Array(200).fill(7)).toString("base64");

const MOCK_WALLET = `(() => {
  const address = ${JSON.stringify(OWNER)};
  const bytes = (n) => new Uint8Array(n).fill(1);
  const account = { address, publicKey: bytes(32), chains: ["solana:mainnet"], features: ["solana:signTransaction", "solana:signAndSendTransaction"] };
  window.__wallet = { rejectSign: false, rejectSend: false, sendThrows: false, signs: 0, sends: 0 };
  const wallet = { version: "1.0.0", name: "MockWallet", icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=", chains: ["solana:mainnet"], accounts: [account],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: [0], signTransaction: async (i) => { window.__wallet.signs++; if (window.__wallet.rejectSign) throw new Error("User rejected the request"); return [{ signedTransaction: i.transaction }]; } },
      "solana:signAndSendTransaction": { version: "1.0.0", supportedTransactionVersions: [0], signAndSendTransaction: async () => { window.__wallet.sends++; if (window.__wallet.rejectSend) throw new Error("User rejected the request"); if (window.__wallet.sendThrows) throw new Error("socket hang up"); return [{ signature: bytes(64) }]; } },
    } };
  const register = (api) => api.register(wallet);
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
  window.addEventListener("wallet-standard:app-ready", (e) => register(e.detail));
})();`;

function trader(collateralUsd: number) {
  const fx = JSON.parse(readFileSync("test/fixtures/trader-one-position.json", "utf8"));
  const sub = fx.snapshot.subaccounts[0]; sub.spotCollaterals = []; sub.collateral = String(Math.round(collateralUsd * 1e6)); sub.orders = [];
  return buildTraderBody(fx, { price: 59.6, isMark: true, at: new Date().toISOString(), ageMs: 400, stale: false, source: "Phoenix mark price" } as any, undefined);
}
const book = { ticker: "JUP:POLY-X", strikeUsd: 40, status: "open", quotedAtMs: Date.now(), executable: null, yesBid: [{ p: "150000", q: "5000" }], yesAsk: [{ p: "200000", q: "5000" }, { p: "250000", q: "5000" }] };

interface Opts { orders?: Record<string, { saleUsdc: string; saleJusd: string }>; seedLedger?: Record<string, { conv: string[]; dep: string[]; at: number }>; saleUsdc?: string; saleJusd?: string; executeStatus?: number; ticketTtlMs?: number; effectsOk?: boolean; depositEffectsOk?: boolean; confirmDepositCredit?: boolean }
async function setup(page: Page, o: Opts = {}) {
  const calls: Record<string, any[]> = { execute: [], order: [], convert: [], deposit: [], reconcile: [] };
  let lastDeposit = "0";
  let collateral = 180;
  await page.addInitScript(MOCK_WALLET);
  if (o.seedLedger) await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`wicklift:ledger:v1:${OWNER}`, JSON.stringify(o.seedLedger)]);
  await page.route("**/api/phoenix/trader**", (r) => r.fulfill({ json: trader(collateral) }));
  await page.route("**/api/markets**", (r) => r.fulfill({ json: { markets: [], quotes: [], fetchedAt: Date.now() } }));
  await page.route("**/api/jupiter/markets**", (r) => r.fulfill({ json: { provider: "jupiter", tradingActive: true, listAgeMs: 0, listStale: false, markets: [{ marketId: "POLY-X", eventId: "E", eventTitle: "What price will Solana hit in December?", strikeUsd: 40, bookFetched: true, quote: book, closeTime: 1798779600 }] } }));
  await page.route("**/api/jupiter/status**", (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.get("order")) return r.fulfill({ json: { order: { status: "filled" } } });
    return r.fulfill({ json: { positions: { data: [{ pubkey: "PosPubkey1111111111111111111111111111111111", marketId: "POLY-X", contractsDecimal: "25", isYes: true }] } } });
  });
  await page.route("**/api/jupiter/order", async (r) => {
    const b = r.request().postDataJSON(); calls.order.push(b);
    const expires = Date.now() + (o.ticketTtlMs ?? 90_000);
    if (b.kind === "buy") return r.fulfill({ json: { transaction: TX, execution: { context: { id: "c" } }, ticket: "tkt-buy", ticketExpiresAt: expires, checks: ["programs allow-listed"], order: { orderPubkey: ORDER, contractsDecimal: "25", orderCostUsd: "5000000", estimatedTotalFeeUsd: "90000", maxBuyPriceUsd: "210000" } } });
    return r.fulfill({ json: { transaction: TX, execution: { context: { id: "c" } }, ticket: "tkt-sell", ticketExpiresAt: expires, checks: ["programs allow-listed"], simulatedProceedsMicro: { usdc: "0", jupusd: "9500000" }, order: { orderPubkey: ORDER } } });
  });
  await page.route("**/api/jupiter/execute", async (r) => {
    calls.execute.push(r.request().postDataJSON());
    if (o.executeStatus && o.executeStatus >= 400) return r.fulfill({ status: o.executeStatus, json: { error: "failed", detail: "network error talking to Jupiter", uncertain: true } });
    return r.fulfill({ json: { result: { signature: SIG, status: "submitted" } } });
  });
  // Chain reconciliation is derived from the order and the signatures the ledger sends, exactly like the server route does.
  await page.route("**/api/jupiter/reconcile", (r) => {
    const b = r.request().postDataJSON(); calls.reconcile.push(b);
    const sale = o.orders?.[b.order] ?? { saleUsdc: o.saleUsdc ?? "0", saleJusd: o.saleJusd ?? "9500000" };
    const swapped = b.convSigs.length > 0 && o.effectsOk !== false, deposited = b.depSigs.length > 0 && o.depositEffectsOk !== false;
    return r.fulfill({ json: { proceeds: { usdcMicro: sale.saleUsdc, jupusdMicro: sale.saleJusd, sigs: ["FillSig1"], failedSigs: [], txCount: 2, fillSlot: 100 },
      convertedJupusdMicro: swapped ? sale.saleJusd : "0", convertedUsdcMicro: swapped ? "9490000" : "0", convPending: 0,
      depositedMicro: deposited ? (lastDeposit !== "0" ? lastDeposit : sale.saleUsdc) : "0", depPending: 0, unlinkedDepositMicro: "0" } });
  });
  // The wallet ALSO holds 50 unrelated JupUSD and 80 unrelated USDC: none of it may be converted or deposited.
  await page.route("**/api/balance**", (r) => r.fulfill({ json: { usdcMicro: "80000000", jupusdMicro: "59500000", lamports: "50000000", at: Date.now() } }));
  await page.route("**/api/jupiter/convert", (r) => { calls.convert.push(r.request().postDataJSON()); return r.fulfill({ json: { transaction: TX, quote: { inMicro: "9500000", expectedOutMicro: "9490000", minOutMicro: "9440000", slippageBps: 30 }, checks: ["quote matches"] } }); });
  await page.route("**/api/phoenix/deposit", (r) => { const body = r.request().postDataJSON(); calls.deposit.push(body); lastDeposit = body.amountMicro; return r.fulfill({ json: { transaction: TX, checks: ["deposit only"] } }); });
  let deposited = false; // set once the deposit transaction was built; later effects calls are about the deposit
  page.on("request", (rq) => { if (rq.url().includes("/api/phoenix/deposit")) deposited = true; });
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", JUSD = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
  await page.route("**/api/tx-effects**", (r) => r.fulfill({ json: deposited
    ? { confirmed: true, ok: o.depositEffectsOk !== false, tokenDeltaMicro: { [USDC]: "-9490000" }, lamportsDelta: "-5000" }
    : { confirmed: true, ok: o.effectsOk !== false, tokenDeltaMicro: { [JUSD]: "-9500000", [USDC]: "9490000" }, lamportsDelta: "-5000" } }));
  const bump = (usd: number) => { collateral += usd; };
  return { calls, bump };
}

async function connect(page: Page) {
  await page.goto("/app");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: /MockWallet/ }).click();
  await expect(page.getByText("Buy protection (Jupiter route)")).toBeVisible({ timeout: 30_000 });
}
const buyAndSell = async (page: Page) => {
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Sign purchase in your wallet" }).click();
  await expect(page.getByText(/Order status:/)).toBeVisible();
  await page.getByRole("button", { name: "Prepare sale" }).click();
  await page.getByRole("button", { name: "Sign sale in your wallet" }).click();
  await expect(page.getByText(/Sale status:/)).toBeVisible();
};

test("[fixture] full workflow: buy, fill, sale, convert ONLY the sale's JupUSD, deposit ONLY confirmed proceeds, credit verified", async ({ page }) => {
  const { calls, bump } = await setup(page);
  await connect(page);
  await buyAndSell(page);
  expect(calls.execute).toHaveLength(2);
  expect(calls.execute.map((e) => e.ticket)).toEqual(["tkt-buy", "tkt-sell"]); // each submission carries its own operation ticket
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await expect(page.getByTestId("proceeds")).toContainText("9.50 JupUSD");
  expect(calls.reconcile[0].order).toBe(ORDER); // proceeds are read for THAT order, not from a balance difference
  await page.getByRole("button", { name: "Check JupUSD from this sale" }).click();
  await expect(page.getByText(/came from this sale/)).toBeVisible();
  await page.getByRole("button", { name: "Review conversion" }).click();
  await expect(page.getByRole("button", { name: "Sign swap in your wallet" })).toBeVisible();
  expect(calls.convert[0]).toMatchObject({ jupusdMicro: "9500000", orderPubkey: ORDER, convSigs: [] }); // NOT the 59.50 JupUSD in the wallet
  await page.getByRole("button", { name: "Sign swap in your wallet" }).click();
  await expect(page.getByText(/Confirmed on-chain/).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Review deposit" }).click();
  await expect(page.getByRole("button", { name: "Sign deposit in your wallet" })).toBeVisible();
  expect(calls.deposit[0].amountMicro).toBe("9490000"); expect(calls.deposit[0].orderPubkey).toBe(ORDER); expect(calls.deposit[0].convSigs).toHaveLength(1); // the swap signature is linked to the order // the USDC the confirmed swap produced, NOT the 80 USDC already in the wallet
  bump(9.49);
  await page.getByRole("button", { name: "Sign deposit in your wallet" }).click();
  await expect(page.getByText(/Rescued: Phoenix credited the margin/)).toBeVisible({ timeout: 40_000 });
  // proceeds are used up: no second deposit can be built from the same sale
  await expect(page.getByRole("button", { name: "Review deposit" })).toHaveCount(0);
});

test("[fixture] user declines the purchase in the wallet: nothing is sent, and retry works", async ({ page }) => {
  const { calls } = await setup(page);
  await connect(page);
  await page.evaluate(() => { (window as any).__wallet.rejectSign = true; });
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Sign purchase in your wallet" }).click();
  await expect(page.getByText("You declined in your wallet. Nothing was sent.")).toBeVisible();
  expect(calls.execute).toHaveLength(0);
  await page.evaluate(() => { (window as any).__wallet.rejectSign = false; });
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Sign purchase in your wallet" }).click();
  await expect(page.getByText(/Order status:/)).toBeVisible();
  expect(calls.execute).toHaveLength(1);
});

test("[fixture] uncertain submission is reported as UNCERTAIN and is never retried automatically", async ({ page }) => {
  const { calls } = await setup(page, { executeStatus: 502 });
  await connect(page);
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Sign purchase in your wallet" }).click();
  await expect(page.getByText(/UNCERTAIN/)).toBeVisible();
  await page.waitForTimeout(4000);
  expect(calls.execute).toHaveLength(1);
});

test("[fixture] a stale quote is refused before the wallet is asked to sign", async ({ page }) => {
  const { calls } = await setup(page, { ticketTtlMs: -1000 });
  await connect(page);
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Sign purchase in your wallet" }).click();
  await expect(page.getByText(/stale/)).toBeVisible();
  expect(await page.evaluate(() => (window as any).__wallet.signs)).toBe(0);
  expect(calls.execute).toHaveLength(0);
});

test("[fixture] sale proceeds not confirmed yet: nothing can be deposited", async ({ page }) => {
  await setup(page, { saleUsdc: "0", saleJusd: "0" });
  await connect(page);
  await buyAndSell(page);
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await expect(page.getByTestId("proceeds")).toContainText("No proceeds are confirmed");
  await expect(page.getByText("Available after step 2 shows confirmed USDC from your sale.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Review deposit" })).toHaveCount(0);
});

test("[fixture] sale paid USDC directly: deposit is capped at the user's cap and never exceeds the sale", async ({ page }) => {
  const { calls } = await setup(page, { saleUsdc: "12000000", saleJusd: "0" });
  await connect(page);
  await buyAndSell(page);
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await expect(page.getByTestId("proceeds")).toContainText("12.00 USDC");
  await page.getByLabel(/Your cap in USDC/).fill("7");
  await page.getByRole("button", { name: "Review deposit" }).click();
  await expect(page.getByRole("button", { name: "Sign deposit in your wallet" })).toBeVisible();
  expect(calls.deposit[0].amountMicro).toBe("7000000");
});

test("[fixture] deposit with an unknown outcome locks further deposits until the user confirms it was not sent", async ({ page }) => {
  const { calls } = await setup(page, { saleUsdc: "12000000", saleJusd: "0" });
  await connect(page);
  await buyAndSell(page);
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await page.evaluate(() => { (window as any).__wallet.sendThrows = true; });
  await page.getByRole("button", { name: "Review deposit" }).click();
  await page.getByRole("button", { name: "Sign deposit in your wallet" }).click();
  await expect(page.getByText(/UNCERTAIN/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Review deposit" })).toHaveCount(0); // no blind retry
  await page.getByRole("button", { name: /deposit was NOT sent/ }).click();
  await expect(page.getByRole("button", { name: "Review deposit" })).toBeVisible();
  expect(calls.deposit).toHaveLength(1);
});

test("[fixture] a deposit that confirms as FAILED on-chain is never called a rescue", async ({ page }) => {
  await setup(page, { saleUsdc: "12000000", saleJusd: "0", depositEffectsOk: false });
  await connect(page);
  await buyAndSell(page);
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await page.getByRole("button", { name: "Review deposit" }).click();
  await page.getByRole("button", { name: "Sign deposit in your wallet" }).click();
  await expect(page.getByText(/FAILED on-chain/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Rescued:/)).toHaveCount(0);
});

async function reconnect(page: Page) {
  await page.goto("/app");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: /MockWallet/ }).click();
  await expect(page.getByText("Buy protection (Jupiter route)")).toBeVisible({ timeout: 30_000 });
}

test("[fixture] reconciliation survives a refresh: the saved order is resumed and its deposit cannot be repeated", async ({ page }) => {
  const { calls, bump } = await setup(page, { saleUsdc: "12000000", saleJusd: "0" });
  await connect(page);
  await buyAndSell(page);
  await page.getByRole("button", { name: "Check confirmed sale proceeds" }).click();
  await page.getByRole("button", { name: "Review deposit" }).click();
  await expect(page.getByRole("button", { name: "Sign deposit in your wallet" })).toBeVisible();
  bump(12);
  await page.getByRole("button", { name: "Sign deposit in your wallet" }).click();
  await expect(page.getByText(/Rescued: Phoenix credited the margin/)).toBeVisible({ timeout: 40_000 });
  await page.reload();
  await reconnect(page);
  await page.getByRole("button", { name: /Resume sale order/ }).click();
  await expect(page.getByTestId("sale-order")).toBeVisible();
  await expect(page.getByText(/Wicklift will deposit at most/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Review deposit" })).toBeDisabled(); // already deposited: nothing left to deposit
  const last = calls.reconcile[calls.reconcile.length - 1];
  expect(last.depSigs).toHaveLength(1); // the ledger carried the deposit signature across the refresh
});

test("[fixture] different sale orders never share proceeds or deposits", async ({ page }) => {
  const { calls } = await setup(page, {
    orders: { [A]: { saleUsdc: "12000000", saleJusd: "0" }, [B]: { saleUsdc: "8000000", saleJusd: "0" } },
    seedLedger: { [A]: { conv: [], dep: [DS], at: 2 }, [B]: { conv: [], dep: [], at: 1 } },
  });
  await reconnect(page);
  await page.getByRole("button", { name: `Resume sale order ${A.slice(0, 6)}…${A.slice(-4)}` }).click();
  await expect(page.getByRole("button", { name: "Review deposit" })).toBeDisabled(); // A is fully deposited
  await page.reload(); await reconnect(page);
  await page.getByRole("button", { name: `Resume sale order ${B.slice(0, 6)}…${B.slice(-4)}` }).click();
  await expect(page.getByRole("button", { name: "Review deposit" })).toBeEnabled(); // B is untouched by A's deposit
  await page.getByRole("button", { name: "Review deposit" }).click();
  await expect(page.getByRole("button", { name: "Sign deposit in your wallet" })).toBeVisible();
  expect(calls.deposit[0]).toMatchObject({ orderPubkey: B, amountMicro: "8000000", depSigs: [] });
  expect(calls.deposit[0].knownLinked).toContain(DS); // A's deposit is known, but is not counted against B
});
