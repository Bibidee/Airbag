import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import { dipMarketsFromEvent, isSolHitEvent, JEvent, MIN_ORDER_USDC_MICRO, parseDipStrike, parseJupBook, toStrikeQuote, validateBuy } from "../lib/jupiter";
import { guardTransaction, type DecodedTx } from "../lib/tx-guard";
import { JUP_AGGREGATOR, JUP_KEEPER, JUP_PREDICTION, JUPUSD_MINT } from "../lib/jupiter-guard";
import { USDC_MINT_JUP } from "../lib/jupiter";

// FIXTURE: a snapshot of Jupiter's real GET /events/POLY-89525?includeMarkets=true response (8 Dec 2026), see docs/evidence.
const fx = () => { const j = JSON.parse(readFileSync("test/fixtures/jupiter-sol-2026-event.json", "utf8")); return JEvent.parse(j.data ?? j); };

describe("jupiter market parsing (fixture)", () => {
  it("parses dip titles only", () => { expect(parseDipStrike("↓ 50")).toBe(50); expect(parseDipStrike("↑ 140")).toBeNull(); expect(parseDipStrike("↓ abc")).toBeNull(); expect(parseDipStrike("↓ 0")).toBeNull(); });
  it("accepts only 'What price will Solana hit' events", () => { expect(isSolHitEvent("What price will Solana hit in 2026?")).toBe(true); expect(isSolHitEvent("What price will Bitcoin hit in 2026?")).toBe(false); expect(isSolHitEvent(undefined)).toBe(false); });
  it("keeps dip markets, drops up markets, keeps status for the caller to filter", () => {
    const m = dipMarketsFromEvent(fx()); expect(m.length).toBeGreaterThan(3); expect(m.every((x) => x.strikeUsd > 0)).toBe(true);
    expect(m.find((x) => x.strikeUsd === 50 && x.status === "open")).toBeTruthy(); expect(m.some((x) => x.marketId === "POLY-2467463")).toBe(false); // ↑ 140
  });
  it("wrong event title yields no markets", () => { const e = fx(); (e.metadata as any).title = "Will it rain?"; expect(dipMarketsFromEvent(e)).toEqual([]); });
  it("parses an order book into bids and asks (ask = 1 - NO bid)", () => {
    const b = parseJupBook({ yes_dollars: [["0.4000", 10], ["0.4100", 5.9]], no_dollars: [["0.5000", 7], ["0.5500", 3]] });
    expect(b.yesBid.map((l) => l.priceMicro)).toEqual([410000n, 400000n]); expect(b.yesBid[0].qty).toBe(5n);
    expect(b.yesAsk.map((l) => l.priceMicro)).toEqual([450000n, 500000n]);
  });
  it("never marks a quote executable", () => { const m = dipMarketsFromEvent(fx()).find((x) => x.status === "open")!; expect(toStrikeQuote(m, { yesBid: [], yesAsk: [] }, Date.now()).executable).toBeNull(); });
});

describe("validateBuy", () => {
  const m = dipMarketsFromEvent(fx()).filter((x) => x.status === "open");
  const ok = { owner: "x", marketId: m[0].marketId, usdcMicro: 5_000_000n };
  it("accepts an allow-listed open market at $5", () => { expect(validateBuy(ok, m, 100_000_000n).marketId).toBe(m[0].marketId); });
  it("rejects a market outside the allow-list", () => { expect(() => validateBuy({ ...ok, marketId: "POLY-1" }, m, 100_000_000n)).toThrow(/allow-list/); });
  it("rejects below the $5 minimum and above the cap", () => { expect(() => validateBuy({ ...ok, usdcMicro: MIN_ORDER_USDC_MICRO - 1n }, m, 100_000_000n)).toThrow(/minimum/); expect(() => validateBuy({ ...ok, usdcMicro: 200_000_000n }, m, 100_000_000n)).toThrow(/cap/); });
});

describe("guard with the observed Jupiter shape (synthetic, mirrors a real fra1 build)", () => {
  const U = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
  const acc = (address: string, signer = false, writable = true) => ({ address, signer, writable });
  const tx = (over: Partial<DecodedTx> = {}, extraSigner = JUP_KEEPER, keeperWritable = false): DecodedTx => ({ feePayer: U, numSigners: 2, ixs: [
    { programAddress: "ComputeBudget111111111111111111111111111111", accounts: [], data: new Uint8Array(9) },
    { programAddress: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", accounts: [acc(U, true), acc("4PFR1A5kHoSKGEqoGRivWBdtyGcmgHKArvLFHEeycFGS"), acc(U, true), acc(JUPUSD_MINT, false, false)], data: new Uint8Array([1]) },
    { programAddress: JUP_AGGREGATOR, accounts: [acc(U, true)], data: new Uint8Array(41) },
    { programAddress: JUP_PREDICTION, accounts: [acc(U, true), acc(extraSigner, true, keeperWritable)], data: new Uint8Array(109) },
  ], ...over });
  const pol = { user: U, providerPrograms: [JUP_AGGREGATOR, JUP_PREDICTION], extraSigners: [JUP_KEEPER], allowedMints: [USDC_MINT_JUP, JUPUSD_MINT] };
  it("accepts the observed shape", () => { expect(() => guardTransaction(tx(), pol)).not.toThrow(); });
  it("rejects an unpinned second signer", () => { expect(() => guardTransaction(tx({}, "So11111111111111111111111111111111111111112"), pol)).toThrow(/signer/); });
  it("rejects the pinned co-signer if it is writable", () => { expect(() => guardTransaction(tx({}, JUP_KEEPER, true), pol)).toThrow(/writable/); });
  it("rejects an ATA created for a mint outside the allow-list", () => { const t = tx(); (t.ixs[1].accounts[3] as any).address = "So11111111111111111111111111111111111111112"; expect(() => guardTransaction(t, pol)).toThrow(/mint/); });
  it("rejects an unknown program", () => { const t = tx(); t.ixs.push({ programAddress: "Stake11111111111111111111111111111111111111", accounts: [], data: new Uint8Array() }); expect(() => guardTransaction(t, pol)).toThrow(/unknown program/); });
  it("rejects a different fee payer", () => { expect(() => guardTransaction(tx({ feePayer: "So11111111111111111111111111111111111111112" }), pol)).toThrow(/fee payer/); });
});
