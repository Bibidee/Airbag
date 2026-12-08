import { describe, it, expect } from "vitest";
import { compareStrategies, feeUsd, isEligible, marginGap, planContract, plansByExpiry, walkBuy, type PlanContract } from "../lib/planner";
import { liqPriceLong, type Perp } from "../lib/liq";

const pos: Perp = { sizeSol: 16, entry: 60, collateral: 100 }; // 9.6x
const mark = 60, now = 1_000_000;
const day = 86_400_000;
const c = (id: string, strike: number, days: number, ask: number): PlanContract => ({ marketId: id, strikeUsd: strike, closesAtMs: now + days * day, asks: [{ price: ask, qty: 500 }], bids: [{ price: 0.9, qty: 200 }] });

describe("planner", () => {
  it("fee estimate matches Jupiter's published examples", () => { expect(feeUsd(0.25, 100)).toBe(1.32); expect(feeUsd(0.4, 100)).toBe(1.68); expect(feeUsd(0.1, 100)).toBe(0.63); });
  it("walks the book and never exceeds the budget", () => {
    const w = walkBuy([{ price: 0.2, qty: 10 }, { price: 0.3, qty: 1000 }], 33); expect(w.costUsd).toBeLessThanOrEqual(33); expect(w.contracts).toBeGreaterThan(10);
    expect(walkBuy([], 33).contracts).toBe(0);
  });
  it("eligibility needs a buffer above liquidation and headroom below the mark", () => { const liq = liqPriceLong(pos); expect(isEligible(liq, liq, mark)).toBe(false); expect(isEligible(Math.ceil(liq * 1.03) + 0.01, liq, mark)).toBe(true); expect(isEligible(mark, liq, mark)).toBe(false); });
  it("picks the nearest eligible strike per expiry", () => {
    const liq = liqPriceLong(pos), lo = Math.ceil(liq * 1.03) + 0.5, cs = [c("a", lo, 10, 0.3), c("b", lo + 1, 10, 0.4), c("c", lo, 30, 0.35), c("d", 10, 10, 0.05)];
    const p = plansByExpiry(pos, mark, cs, 33, now); expect(p.map((x) => x.contract.marketId)).toEqual(["a", "c"]); expect(p[0].liqAfterRescue).toBeLessThan(liq);
  });
  it("computes the extra margin that makes the nearest strike eligible", () => {
    const g = marginGap(pos, mark, [c("x", 50, 10, 0.4), c("y", 40, 10, 0.2)], now)!; expect(g.strikeUsd).toBe(50);
    expect(g.addMarginUsd).toBeGreaterThan(0); expect(isEligible(50, g.liqAfterMargin, mark)).toBe(true);
    expect(marginGap(pos, mark, [], now)).toBeNull();
  });
  it("compares splits of one budget, with the all-margin baseline first", () => {
    const rows = compareStrategies(pos, mark, [c("x", 58, 10, 0.3)], 33, now); expect(rows[0].key).toBe("m100"); expect(rows[0].contracts).toBe(0);
    expect(rows.every((r) => r.marginUsd + r.contractsUsd <= 33.01)).toBe(true);
    const allMargin = rows[0].liqNow; expect(allMargin).toBeLessThan(liqPriceLong(pos));
  });
  it("plan reports depth and a conservative sale", () => { const p = planContract(pos, mark, c("a", 58, 10, 0.3), 33, now); expect(p.proceedsConservativeUsd).toBeLessThan(p.proceedsAtParUsd); expect(p.bidDepthAtAssumedSale).toBe(200); });
});

import { walkSell, walkBuy as wb, planContract as pc, compareStrategies as cs, feeUsd as fu } from "../lib/planner";
describe("sale fees and executable quantities", () => {
  it("walkSell charges the fee and cannot sell more than the bids absorb", () => {
    const r = walkSell([{ price: 0.5, qty: 10 }, { price: 0.4, qty: 10 }], 25);
    expect(r.filled).toBe(20); expect(r.grossUsd).toBe(9); expect(r.netUsd).toBeLessThan(r.grossUsd);
  });
  it("walkBuy charges the fee per level, not at the first price only", () => {
    const r = wb([{ price: 0.1, qty: 10 }, { price: 0.5, qty: 100 }], 20);
    expect(r.feeUsd).toBeCloseTo(fu(0.1, 10) + fu(0.5, r.contracts - 10), 2);
    expect(r.costUsd).toBeLessThanOrEqual(20);
  });
  it("planContract subtracts the sale fee from the assumed proceeds", () => {
    const c = { marketId: "m", strikeUsd: 50, closesAtMs: 2e12, asks: [{ price: 0.4, qty: 1000 }], bids: [{ price: 0.35, qty: 20 }] };
    const p = pc({ sizeSol: 16, entry: 60, collateral: 100 }, 60, c, 40, 0);
    expect(p.saleFeeUsd).toBeGreaterThan(0); expect(p.proceedsConservativeUsd).toBeLessThan(p.contracts * 0.85);
    expect(p.bookExitContracts).toBe(20); expect(p.bookExitContracts).toBeLessThan(p.contracts);
  });
  it("hybrid rows use contracts that are eligible only after the margin is added", () => {
    const pos = { sizeSol: 16, entry: 60, collateral: 100 }; // liq ≈ 54.85: a $50 strike is NOT eligible without margin
    const c = { marketId: "m50", strikeUsd: 50, closesAtMs: 2e12, asks: [{ price: 0.4, qty: 1000 }], bids: [{ price: 0.35, qty: 20 }] };
    const rows = cs(pos, 60, [c], 200, 0);
    const hybrid = rows.find((r) => r.key === "m75")!;
    expect(hybrid.strikeUsd).toBe(50); expect(hybrid.contracts).toBeGreaterThan(0);
    expect(rows.find((r) => r.key === "m0")!.strikeUsd).toBeNull();
  });
});
