/**
 * Protection planner: compares touch contracts across expiries and strategies for ONE SOL long. Pure estimation, no network.
 * Every figure here is an ESTIMATE from displayed order books and the local liquidation model (lib/liq.ts); the real fee
 * is returned when an order is built, and the real fill is whatever the order status says.
 */
import { collateralForLiq, liqPriceLong, type Perp } from "./liq";

export const BUFFER_PCT = 3; // a strike must sit at least this far above liquidation (same rule as the replay and pickStrike)
export const HEADROOM_PCT = 1; // and at least this far below the mark
export const FEE_RATE = 0.07; // Jupiter's documented fee shape ≈ 0.07 · p · (1 − p) per contract, rounded up to the cent
export const ASSUMED_SALE_PRICE = 0.85; // conservative sale price per contract after a touch (the replay's alert bid); a sale is NOT guaranteed

export interface Level { price: number; qty: number } // USD per contract, whole contracts
export interface PlanContract { marketId: string; strikeUsd: number; closesAtMs: number; asks: Level[]; bids: Level[]; eventTitle?: string }

export const feeUsd = (price: number, n: number) => Math.ceil(n * FEE_RATE * price * (1 - price) * 100 - 1e-9) / 100;

/** Buy as many contracts as `budgetUsd` pays for, walking the asks; the fee is charged per level (rounded up to the cent, as Jupiter documents). */
export function walkBuy(asks: Level[], budgetUsd: number) {
  const sorted = [...asks].filter((l) => l.price > 0 && l.price < 1 && l.qty > 0).sort((a, b) => a.price - b.price);
  let n = 0, cost = 0, fee = 0, depth = 0;
  for (const l of sorted) depth += l.qty;
  const levelCost = (l: Level, t: number) => t * l.price + feeUsd(l.price, t);
  for (const l of sorted) {
    const remaining = budgetUsd - cost; if (remaining <= 0) break;
    let take = Math.min(l.qty, Math.floor(remaining / l.price));
    while (take > 0 && levelCost(l, take) > remaining + 1e-9) take--;
    if (take <= 0) break;
    n += take; cost += levelCost(l, take); fee += feeUsd(l.price, take);
    if (take < l.qty) break;
  }
  return { contracts: n, costUsd: Math.round(cost * 100) / 100, feeUsd: Math.round(fee * 100) / 100, avgAllInPrice: n ? cost / n : null, depthContracts: depth, completeAtBudget: n > 0 };
}
/** Selling `n` contracts into the CURRENT bids: contracts that fill, gross proceeds, and the sale fee (charged on sells too). */
export function walkSell(bids: Level[], n: number) {
  const sorted = [...bids].filter((l) => l.price > 0 && l.price < 1 && l.qty > 0).sort((a, b) => b.price - a.price);
  let left = n, gross = 0, fee = 0, filled = 0;
  for (const l of sorted) { if (left <= 0) break; const t = Math.min(left, l.qty); gross += t * l.price; fee += feeUsd(l.price, t); filled += t; left -= t; }
  return { filled, grossUsd: Math.round(gross * 100) / 100, feeUsd: Math.round(fee * 100) / 100, netUsd: Math.round((gross - fee) * 100) / 100 };
}
export const bidDepthAtOrAbove = (bids: Level[], floor: number) => bids.filter((l) => l.price >= floor).reduce((s, l) => s + l.qty, 0);

export const minEligibleStrike = (liq: number) => liq * (1 + BUFFER_PCT / 100);
export const maxEligibleStrike = (mark: number) => mark * (1 - HEADROOM_PCT / 100);
export const isEligible = (strike: number, liq: number, mark: number) => strike >= minEligibleStrike(liq) && strike < maxEligibleStrike(mark);

export interface ContractPlan {
  contract: PlanContract; eligible: boolean; contracts: number; costUsd: number; feeUsd: number; avgAllInPrice: number | null; depthContracts: number;
  bidDepthAtAssumedSale: number; saleFeeUsd: number; proceedsConservativeUsd: number; proceedsAtParUsd: number; bookExitUsd: number; bookExitContracts: number; liqAfterRescue: number; daysToExpiry: number;
}
export function planContract(pos: Perp, mark: number, c: PlanContract, budgetUsd: number, now: number): ContractPlan {
  const liq = liqPriceLong(pos), w = walkBuy(c.asks, budgetUsd);
  // Scenario sale after a touch: price assumed, but the quantity cannot exceed what the book can absorb today at all, and the sale fee is charged.
  const saleFee = feeUsd(ASSUMED_SALE_PRICE, w.contracts), conservative = Math.max(0, w.contracts * ASSUMED_SALE_PRICE - saleFee), par = w.contracts;
  const exit = walkSell(c.bids, w.contracts);
  return { contract: c, eligible: isEligible(c.strikeUsd, liq, mark), ...w, avgAllInPrice: w.avgAllInPrice, bidDepthAtAssumedSale: bidDepthAtOrAbove(c.bids, ASSUMED_SALE_PRICE), saleFeeUsd: saleFee,
    proceedsConservativeUsd: Math.round(conservative * 100) / 100, proceedsAtParUsd: par, bookExitUsd: exit.netUsd, bookExitContracts: exit.filled,
    liqAfterRescue: liqPriceLong({ ...pos, collateral: pos.collateral + conservative }), daysToExpiry: Math.max(0, (c.closesAtMs - now) / 86_400_000) };
}

/** For each expiry, the nearest eligible strike (the one closest above the liquidation buffer). */
export function plansByExpiry(pos: Perp, mark: number, contracts: PlanContract[], budgetUsd: number, now: number): ContractPlan[] {
  const liq = liqPriceLong(pos), byExp = new Map<number, PlanContract>();
  for (const c of contracts) {
    if (c.closesAtMs <= now || !isEligible(c.strikeUsd, liq, mark)) continue;
    const cur = byExp.get(c.closesAtMs); if (!cur || c.strikeUsd < cur.strikeUsd) byExp.set(c.closesAtMs, c);
  }
  return [...byExp.values()].sort((a, b) => a.closesAtMs - b.closesAtMs).map((c) => planContract(pos, mark, c, budgetUsd, now));
}

export interface MarginGap { strikeUsd: number; marketId: string; closesAtMs: number; addMarginUsd: number; liqAfterMargin: number }
/** When no strike is eligible: the highest open strike below the mark's headroom, and the upfront margin that makes it eligible. */
export function marginGap(pos: Perp, mark: number, contracts: PlanContract[], now: number): MarginGap | null {
  const liq = liqPriceLong(pos);
  const cand = contracts.filter((c) => c.closesAtMs > now && c.strikeUsd < maxEligibleStrike(mark) && c.strikeUsd < minEligibleStrike(liq));
  if (!cand.length) return null;
  const best = cand.reduce((a, b) => (b.strikeUsd > a.strikeUsd ? b : a));
  const target = best.strikeUsd / (1 + BUFFER_PCT / 100);
  const add = Math.ceil(collateralForLiq(pos, target) * 100) / 100;
  return { strikeUsd: best.strikeUsd, marketId: best.marketId, closesAtMs: best.closesAtMs, addMarginUsd: add, liqAfterMargin: liqPriceLong({ ...pos, collateral: pos.collateral + add }) };
}

export interface StrategyRow {
  key: string; label: string; marginUsd: number; contractsUsd: number; strikeUsd: number | null; contracts: number; liqNow: number; liqAfterRescue: number | null;
  needsRescueSignature: boolean; note: string;
}
/** Same budget, five splits between upfront margin and protection. The all-margin row is the honest baseline. */
export function compareStrategies(pos: Perp, mark: number, contracts: PlanContract[], budgetUsd: number, now: number): StrategyRow[] {
  const rows: StrategyRow[] = [];
  for (const pct of [100, 75, 50, 25, 0]) {
    const m = Math.round(budgetUsd * pct) / 100, rest = Math.round((budgetUsd - m) * 100) / 100;
    const p2: Perp = { ...pos, collateral: pos.collateral + m }, liq2 = liqPriceLong(p2);
    const label = pct === 100 ? "All margin" : pct === 0 ? "All protection" : `${pct}% margin + ${100 - pct}% protection`;
    if (rest <= 0) { rows.push({ key: `m${pct}`, label, marginUsd: m, contractsUsd: 0, strikeUsd: null, contracts: 0, liqNow: liq2, liqAfterRescue: null, needsRescueSignature: false, note: "No contract. Liquidation moves immediately and stays there." }); continue; }
    const plans = plansByExpiry(p2, mark, contracts, rest, now).filter((p) => p.contracts > 0);
    if (!plans.length) { rows.push({ key: `m${pct}`, label, marginUsd: m, contractsUsd: 0, strikeUsd: null, contracts: 0, liqNow: liq2, liqAfterRescue: null, needsRescueSignature: false, note: "No eligible strike after this margin, so the protection part cannot be bought." }); continue; }
    const p = plans.reduce((a, b) => (b.contract.closesAtMs > a.contract.closesAtMs ? b : a)); // the longest cover this budget buys
    rows.push({ key: `m${pct}`, label, marginUsd: m, contractsUsd: p.costUsd, strikeUsd: p.contract.strikeUsd, contracts: p.contracts, liqNow: liq2, liqAfterRescue: p.liqAfterRescue, needsRescueSignature: true,
      note: `Rescue needs a sale and a deposit you sign in time. Proceeds assumed at ${Math.round(ASSUMED_SALE_PRICE * 100)}¢ per contract; not guaranteed.` });
  }
  return rows;
}
