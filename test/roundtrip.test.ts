import { describe, expect, it } from "vitest";
import { validateRoundTrip, type RoundTripFacts } from "../lib/roundtrip";
const JP = "JUP", PH = "PHX", EM = "EMB";
const step = (o: any = {}) => ({ sig: "s" + Math.random(), ok: true, slot: 1, usdcMicro: 0n, jupusdMicro: 0n, programs: [JP], ...o });
const good = (): RoundTripFacts => ({ jupPrediction: JP, phoenix: PH, ember: EM,
  buy: step({ slot: 10, usdcMicro: -5_000_000n }), buyOrder: { status: "filled", marketId: "M", confirmedTxs: 2, fillSlot: 11 },
  sale: step({ slot: 20 }), saleOrder: { status: "filled", marketId: "M", usdcMicro: 0n, jupusdMicro: 4_500_000n, fillSlot: 21, failedTxs: 0 },
  swap: step({ slot: 30, programs: ["AGG"], jupusdMicro: -4_500_000n, usdcMicro: 4_490_000n }),
  deposit: step({ slot: 40, programs: [PH, EM], usdcMicro: -4_490_000n }),
  phoenix_: { collateralBeforeUsd: 100, collateralAfterUsd: 104.49, liqBeforeUsd: 40, liqAfterUsd: 38, positionOpen: true } });
describe("validateRoundTrip", () => {
  it("accepts a fully linked round trip", () => { const r = validateRoundTrip(good()); expect(r.problems).toEqual([]); expect(r.marketLinked).toBe(true); });
  it("accepts a USDC-direct sale with no swap", () => {
    const f = good(); f.saleOrder!.usdcMicro = 4_500_000n; f.saleOrder!.jupusdMicro = 0n; delete f.swap; f.deposit!.usdcMicro = -4_500_000n; f.phoenix_!.collateralAfterUsd = 104.5;
    expect(validateRoundTrip(f).problems).toEqual([]);
  });
  it("requires every step", () => { for (const k of ["buy", "buyOrder", "sale", "saleOrder", "deposit"] as const) { const f: any = good(); delete f[k]; expect(validateRoundTrip(f).problems.length, k).toBeGreaterThan(0); } });
  it("requires the swap when the sale paid JupUSD, and forbids a stray one", () => {
    const f = good(); delete f.swap; expect(validateRoundTrip(f).problems.join()).toMatch(/swap transaction is required/);
    const g = good(); g.saleOrder!.jupusdMicro = 0n; g.saleOrder!.usdcMicro = 4_490_000n; expect(validateRoundTrip(g).problems.join()).toMatch(/no JupUSD/);
  });
  it("rejects unfilled orders, different markets, wrong order in time, reused signatures", () => {
    const a = good(); a.buyOrder!.status = "partiallyfilled"; expect(validateRoundTrip(a).problems.join()).toMatch(/not filled/);
    const b = good(); b.saleOrder!.marketId = "OTHER"; expect(validateRoundTrip(b).problems.join()).toMatch(/different markets/);
    const c = good(); c.sale!.slot = 5; expect(validateRoundTrip(c).problems.join()).toMatch(/not after the purchase/);
    const d = good(); d.deposit!.sig = d.buy!.sig; expect(validateRoundTrip(d).problems.join()).toMatch(/more than one step/);
  });
  it("rejects a deposit larger than the sale's proceeds (unrelated funds)", () => { const f = good(); f.deposit!.usdcMicro = -50_000_000n; expect(validateRoundTrip(f).problems.join()).toMatch(/exceeds USDC attributable/); });
  it("rejects a swap that spent more JupUSD than the sale delivered", () => { const f = good(); f.swap!.jupusdMicro = -9_000_000n; expect(validateRoundTrip(f).problems.join()).toMatch(/more JupUSD/); });
  it("rejects wrong programs, failed txs, no collateral credit, and a liquidation price that did not fall", () => {
    const a = good(); a.deposit!.programs = [PH]; expect(validateRoundTrip(a).problems.join()).toMatch(/Phoenix and Ember/);
    const b = good(); b.sale!.ok = false; expect(validateRoundTrip(b).problems.join()).toMatch(/sale transaction failed/);
    const c = good(); c.phoenix_!.collateralAfterUsd = 100; expect(validateRoundTrip(c).problems.join()).toMatch(/collateral did not rise/);
    const d = good(); d.phoenix_!.liqAfterUsd = 41; expect(validateRoundTrip(d).problems.join()).toMatch(/liquidation price did not fall/);
    const e = good(); e.phoenix_!.positionOpen = false; expect(validateRoundTrip(e).problems.join()).toMatch(/no longer open/);
  });
});
