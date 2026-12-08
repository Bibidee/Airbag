import { describe, it, expect } from "vitest";
import { pickStrike, sizeCover, StrikeQuote, BookLevel } from "@/lib/wicklift";
import { liqPriceLong } from "@/lib/liq";

const NOW = 1_800_000_000_000;
const lv = (p: number, q: number): BookLevel => ({ priceMicro: BigInt(Math.round(p * 1e6)), qty: BigInt(q) });
const q = (strike: number, o: Partial<StrikeQuote> = {}): StrikeQuote => ({
  ticker: `T-${strike}`, strikeUsd: strike, status: "open", quotedAtMs: NOW - 5_000, executable: true,
  yesBid: [lv(0.28, 500), lv(0.25, 800)], yesAsk: [lv(0.31, 400), lv(0.34, 800)], ...o,
});
const strikes = [q(35), q(40), q(45), q(50)];

describe("pickStrike", () => {
  it("picks the nearest strike above liq+buffer and below price", () => {
    const r = pickStrike(46, strikes, { markPrice: 59, nowMs: NOW });
    expect(r.ok && r.strike.strikeUsd).toBe(50);
    expect(r.considered.find((c) => c.strikeUsd === 45)?.verdict).toBe("below_buffer"); // 45 < 46*1.03
  });
  it("respects the buffer boundary exactly", () => {
    // 45 / 1.03 = 43.69: liq 43.69 -> window low 45.0000 -> 45 eligible (>=)
    const r = pickStrike(45 / 1.03, strikes, { markPrice: 59, nowMs: NOW });
    expect(r.ok && r.strike.strikeUsd).toBe(45);
  });
  it("reports too_little_headroom when the buffered strike is at/above price", () => {
    const r = pickStrike(55, [q(60), q(65)], { markPrice: 60.2, nowMs: NOW });
    expect(!r.ok && r.code).toBe("too_little_headroom");
  });
  it("reports no_strike_above_liq when every strike is under the buffered liq", () => {
    const r = pickStrike(60, [q(35), q(40)], { markPrice: 70, nowMs: NOW });
    expect(!r.ok && r.code).toBe("no_strike_above_liq");
  });
  it("no strikes", () => { const r = pickStrike(40, [], { markPrice: 60, nowMs: NOW }); expect(!r.ok && r.code).toBe("no_strikes"); });
  it("closed market -> market_closed", () => { const r = pickStrike(46, [q(50, { status: "closed" })], { markPrice: 59, nowMs: NOW }); expect(!r.ok && r.code).toBe("market_closed"); });
  it("stale quote is rejected, not silently used", () => {
    const r = pickStrike(46, [q(50, { quotedAtMs: NOW - 120_000 })], { markPrice: 59, nowMs: NOW });
    expect(!r.ok && r.code).toBe("stale_quote");
  });
  it("thin bid is rejected", () => {
    const r = pickStrike(46, [q(50, { yesBid: [lv(0.2, 10)] })], { markPrice: 59, nowMs: NOW });
    expect(!r.ok && r.code).toBe("thin_bid");
  });
  it("no ask", () => { const r = pickStrike(46, [q(50, { yesAsk: [] })], { markPrice: 59, nowMs: NOW }); expect(!r.ok && r.code).toBe("no_ask"); });
  it("unexecutable route is rejected; unverified (null) is allowed through for read-only quoting", () => {
    expect((pickStrike(46, [q(50, { executable: false })], { markPrice: 59, nowMs: NOW }) as any).code).toBe("not_executable");
    expect(pickStrike(46, [q(50, { executable: null })], { markPrice: 59, nowMs: NOW }).ok).toBe(true);
  });
  it("skips an ineligible nearest strike and takes the next eligible one", () => {
    const r = pickStrike(46, [q(50, { yesBid: [] }), q(55)], { markPrice: 59, nowMs: NOW, minHeadroomPct: 1 });
    expect(r.ok && r.strike.strikeUsd).toBe(55);
  });
  it("does not mutate input ordering", () => {
    const s = [q(50), q(40)]; pickStrike(36, s, { markPrice: 59, nowMs: NOW }); expect(s[0].strikeUsd).toBe(50);
  });
});

// 5x long $1,000 notional at $70 entry (spec example), liq ~57.1 -> target 51
const pos = { sizeSol: 1000 / 70, entry: 70, collateral: 200 };
describe("sizeCover", () => {
  const strike = q(60, { yesAsk: [lv(0.30, 1000)], yesBid: [lv(0.28, 1000)] });
  it("sizes contracts so net proceeds reach the margin needed for the target liquidation", () => {
    const r = sizeCover({ position: pos, strike, targetLiq: 51 });
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.coversTarget).toBe(true);
    expect(r.netProceeds).toBeGreaterThanOrEqual(r.extraMarginNeeded);
    expect(r.newLiq).toBeLessThanOrEqual(51.0001);
    // one fewer contract would not have been enough
    const fewer = sizeCover({ position: pos, strike, targetLiq: 51, maxBudget: r.premium - 1n });
    expect(fewer.ok && fewer.coversTarget).toBe(false);
  });
  it("accounts for fees: premium = cost + buy fee > cost, net < gross", () => {
    const r = sizeCover({ position: pos, strike, targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.buyFee).toBeGreaterThan(0n); expect(r.premium).toBe(r.cost + r.buyFee);
    expect(r.netProceeds).toBe(r.grossSale - r.sellFee); expect(r.sellFee).toBeGreaterThan(0n);
  });
  it("premium as plain margin buys less liquidation distance than the rescue (the honest alternative)", () => {
    const r = sizeCover({ position: pos, strike, targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.newLiqIfPremiumAsMargin).toBeGreaterThan(r.newLiq);
    expect(r.newLiqIfPremiumAsMargin).toBeLessThan(r.currentLiq);
    expect(r.newLiqIfPremiumAsMargin).toBeCloseTo(liqPriceLong({ ...pos, collateral: 200 + Number(r.premium) / 1e6 }), 6);
  });
  it("reduce-instead alternative reaches the same liquidation price with zero premium", () => {
    const r = sizeCover({ position: pos, strike, targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.reduceInstead.liqPrice).toBeCloseTo(r.newLiq, 6); expect(r.reduceInstead.pctClosed).toBeGreaterThan(0);
  });
  it("walks the ask book across levels", () => {
    const s = q(60, { yesAsk: [lv(0.30, 50), lv(0.40, 1000)] });
    const r = sizeCover({ position: pos, strike: s, targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.avgAskMicro).toBeGreaterThan(300_000n);
  });
  it("limits to ask depth and warns", () => {
    const s = q(60, { yesAsk: [lv(0.30, 20)] });
    const r = sizeCover({ position: pos, strike: s, targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.contracts).toBe(20n); expect(r.coversTarget).toBe(false); expect(r.warnings.join(" ")).toMatch(/ask depth/);
  });
  it("budget cap yields a partial cover that never exceeds the budget", () => {
    const budget = 20_000_000n;
    const r = sizeCover({ position: pos, strike, targetLiq: 51, maxBudget: budget }); if (!r.ok) throw 0;
    expect(r.premium).toBeLessThanOrEqual(budget); expect(r.coversTarget).toBe(false);
  });
  it("budget too small for one contract", () => {
    const r = sizeCover({ position: pos, strike, targetLiq: 51, maxBudget: 1n }); expect(!r.ok && r.code).toBe("budget_too_small");
  });
  it("already safe / no asks", () => {
    expect((sizeCover({ position: pos, strike, targetLiq: 90 }) as any).code).toBe("already_safe");
    expect((sizeCover({ position: pos, strike: q(60, { yesAsk: [] }), targetLiq: 51 }) as any).code).toBe("no_ask_liquidity");
  });
  it("flags unverified sale depth instead of implying a quote", () => {
    const r = sizeCover({ position: pos, strike: q(60, { yesBid: [lv(0.28, 10)] }), targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.saleDepthVerified).toBe(false); expect(r.warnings.join(" ")).toMatch(/estimate, not a quote/);
  });
  it("warns on wide spreads", () => {
    const r = sizeCover({ position: pos, strike: q(60, { yesAsk: [lv(0.60, 1000)], yesBid: [lv(0.20, 1000)] }), targetLiq: 51 }); if (!r.ok) throw 0;
    expect(r.warnings.join(" ")).toMatch(/spread/);
  });
});
