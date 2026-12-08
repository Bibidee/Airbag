/**
 * Wicklift decision logic (pure, unit-tested): strike matching and protection sizing for a SOL long.
 * Nothing here performs I/O. Quotes carry their own timestamps so staleness is a first-class input.
 */
import { Micro, MICRO, kalshiTakerFee, mulDivCeil } from "./money";
import { Perp, SOL_RISK, RiskParams, collateralForLiq, liqPriceLong, sizeForLiq } from "./liq";

export interface BookLevel { priceMicro: Micro; qty: bigint } // qty in whole contracts
export type MarketStatus = "open" | "closed" | "settled" | "unknown";

export interface StrikeQuote {
  ticker: string;
  strikeUsd: number;
  status: MarketStatus;
  /** Best first: descending price. */
  yesBid: BookLevel[];
  /** Best first: ascending price. */
  yesAsk: BookLevel[];
  quotedAtMs: number;
  /** null = not verified (a book is not a fill; e.g. the legacy DFlow route could not be checked). */
  executable: boolean | null;
}

export type NoMatchCode =
  | "no_strikes" | "market_closed" | "stale_quote" | "too_little_headroom" | "no_strike_above_liq"
  | "thin_bid" | "no_ask" | "not_executable";

export interface PickOptions {
  markPrice: number;
  nowMs: number;
  bufferPct?: number; // default 3
  maxAgeMs?: number; // default 60_000
  minHeadroomPct?: number; // default 1
  minBidDepth?: Micro; // default $10 of resting bids
}
export interface Considered { ticker: string; strikeUsd: number; verdict: "chosen" | NoMatchCode | "below_buffer" | "above_headroom" | "eligible_but_farther" }
export type PickResult =
  | { ok: true; strike: StrikeQuote; windowLow: number; windowHigh: number; considered: Considered[] }
  | { ok: false; code: NoMatchCode; message: string; windowLow: number; windowHigh: number; considered: Considered[] };

export const bidDepth = (b: BookLevel[]): Micro => b.reduce((s, l) => s + (l.priceMicro * l.qty), 0n);

const MESSAGES: Record<NoMatchCode, string> = {
  no_strikes: "No SOL “how low” strikes are listed for this period.",
  market_closed: "The matching Kalshi market is closed, so the contract can no longer be bought or sold.",
  stale_quote: "Quotes are too old to rely on. Refresh before sizing protection.",
  too_little_headroom: "The nearest strike with a safe buffer sits at or above the current price, so it has already touched or is too close to touch immediately.",
  no_strike_above_liq: "No listed strike sits far enough above your liquidation price to trigger before liquidation.",
  thin_bid: "The matching contract has too little resting bid depth to count on selling it.",
  no_ask: "There is no ask to buy the matching contract right now.",
  not_executable: "The matching contract cannot be traded through the available route right now.",
};

/** Pick the nearest listed strike that sits above liquidation by a buffer and below the current price by a headroom. Long positions only (V1). */
export function pickStrike(liqPrice: number, strikes: StrikeQuote[], o: PickOptions): PickResult {
  const buffer = o.bufferPct ?? 3, maxAge = o.maxAgeMs ?? 60_000, headroom = o.minHeadroomPct ?? 1, minDepth = o.minBidDepth ?? 10n * MICRO;
  const windowLow = liqPrice * (1 + buffer / 100);
  const windowHigh = o.markPrice * (1 - headroom / 100);
  const considered: Considered[] = [];
  if (strikes.length === 0) return { ok: false, code: "no_strikes", message: MESSAGES.no_strikes, windowLow, windowHigh, considered };
  const sorted = [...strikes].sort((a, b) => a.strikeUsd - b.strikeUsd);
  let chosen: StrikeQuote | null = null;
  const inWindowFailures: NoMatchCode[] = [];
  let anyAboveBuffer = false;
  for (const s of sorted) {
    if (s.strikeUsd < windowLow) { considered.push({ ticker: s.ticker, strikeUsd: s.strikeUsd, verdict: "below_buffer" }); continue; }
    anyAboveBuffer = true;
    if (s.strikeUsd > windowHigh) { considered.push({ ticker: s.ticker, strikeUsd: s.strikeUsd, verdict: "above_headroom" }); continue; }
    let fail: NoMatchCode | null = null;
    if (s.status !== "open") fail = "market_closed";
    else if (o.nowMs - s.quotedAtMs > maxAge) fail = "stale_quote";
    else if (s.executable === false) fail = "not_executable";
    else if (s.yesAsk.length === 0) fail = "no_ask";
    else if (bidDepth(s.yesBid) < minDepth) fail = "thin_bid";
    if (fail) { inWindowFailures.push(fail); considered.push({ ticker: s.ticker, strikeUsd: s.strikeUsd, verdict: fail }); continue; }
    if (!chosen) { chosen = s; considered.push({ ticker: s.ticker, strikeUsd: s.strikeUsd, verdict: "chosen" }); }
    else considered.push({ ticker: s.ticker, strikeUsd: s.strikeUsd, verdict: "eligible_but_farther" });
  }
  if (chosen) return { ok: true, strike: chosen, windowLow, windowHigh, considered };
  const order: NoMatchCode[] = ["stale_quote", "market_closed", "not_executable", "no_ask", "thin_bid"];
  const code: NoMatchCode = inWindowFailures.length
    ? order.find((c) => inWindowFailures.includes(c))!
    : anyAboveBuffer ? "too_little_headroom" : "no_strike_above_liq";
  return { ok: false, code, message: MESSAGES[code], windowLow, windowHigh, considered };
}

/* ------------------------------------------------------------------ sizing */

export interface SizeInput {
  position: Perp; // collateral in USDC (number) — sizing converts to micro at the boundary
  strike: StrikeQuote;
  targetLiq: number; // desired liquidation price after the rescue deposit
  /** Assumed YES bid at which contracts are sold during a rescue. Default 0.85 = the alert threshold. */
  assumedSaleBidMicro?: Micro;
  /** Cap on premium (cost + buy fee). If binding, the cover is partial. */
  maxBudget?: Micro;
  risk?: RiskParams;
}
export type SizeCode = "unreachable_target" | "no_ask_liquidity" | "budget_too_small" | "already_safe";
export type SizeResult =
  | {
      ok: true;
      contracts: bigint;
      cost: Micro; buyFee: Micro; premium: Micro;
      grossSale: Micro; sellFee: Micro; netProceeds: Micro;
      extraMarginNeeded: Micro;
      coversTarget: boolean;
      currentLiq: number; newLiq: number;
      premiumPctOfMargin: number;
      /** Liquidation price if the same premium were posted as margin today. */
      newLiqIfPremiumAsMargin: number;
      /** Close this fraction of the position instead (no premium) to reach the same new liquidation price. */
      reduceInstead: { sizeSol: number; pctClosed: number; liqPrice: number };
      avgAskMicro: Micro;
      assumedSaleBidMicro: Micro;
      /** True only when the sale side can be checked against observed depth at the assumed bid. */
      saleDepthVerified: boolean;
      warnings: string[];
    }
  | { ok: false; code: SizeCode; message: string };

export function walkAsk(asks: BookLevel[], n: bigint): { cost: Micro; filled: bigint } {
  let rem = n, cost = 0n;
  for (const l of asks) { if (rem <= 0n) break; const take = l.qty < rem ? l.qty : rem; cost += take * l.priceMicro; rem -= take; }
  return { cost, filled: n - rem };
}
const saleNet = (n: bigint, bid: Micro) => n * bid - kalshiTakerFee(n, bid);

const toMicro = (usd: number): Micro => BigInt(Math.ceil(usd * 1e6 - 1e-6));

export function sizeCover(i: SizeInput): SizeResult {
  const risk = i.risk ?? SOL_RISK;
  const bid = i.assumedSaleBidMicro ?? 850_000n;
  const p = i.position;
  const currentLiq = liqPriceLong(p, risk);
  const needUsd = collateralForLiq(p, i.targetLiq, risk);
  if (needUsd <= 0) return { ok: false, code: "already_safe", message: "Your liquidation price is already at or below the target." };
  if (i.targetLiq <= 0) return { ok: false, code: "unreachable_target", message: "Target liquidation price must be positive." };
  const need = toMicro(needUsd);
  const totalAsk = i.strike.yesAsk.reduce((s, l) => s + l.qty, 0n);
  if (totalAsk === 0n) return { ok: false, code: "no_ask_liquidity", message: "No contracts are offered for sale." };

  // smallest N with saleNet(N) >= need (saleNet is monotone for p<1)
  let lo = 1n, hi = mulDivCeil(need, 1n, bid - 1n) + 2n; // fee<1 micro/contract upper-bounded; +2 safety
  while (saleNet(hi, bid) < need) hi *= 2n;
  while (lo < hi) { const mid = (lo + hi) / 2n; if (saleNet(mid, bid) >= need) hi = mid; else lo = mid + 1n; }
  let n = lo;
  const warnings: string[] = [];
  if (n > totalAsk) { n = totalAsk; warnings.push("Not enough contracts are offered to reach the target; cover is limited by ask depth."); }

  const price = (m: bigint) => { const w = walkAsk(i.strike.yesAsk, m); const avg = m > 0n ? w.cost / m : 0n; return { cost: w.cost, fee: kalshiTakerFee(m, avg), avg }; };
  if (i.maxBudget !== undefined) {
    // shrink N until premium fits the budget
    let a = 0n, b = n;
    while (a < b) { const mid = (a + b + 1n) / 2n; const q = price(mid); if (q.cost + q.fee <= i.maxBudget) a = mid; else b = mid - 1n; }
    if (a < n) warnings.push("Budget cap limits the cover below the target.");
    n = a;
    if (n === 0n) return { ok: false, code: "budget_too_small", message: "The budget cannot buy a single contract at the current ask." };
  }
  const q = price(n);
  const premium = q.cost + q.fee;
  const gross = n * bid, sellFee = kalshiTakerFee(n, bid), net = gross - sellFee;
  const coversTarget = net >= need;
  const toUsd = (m: Micro) => Number(m) / 1e6;
  const newLiq = liqPriceLong({ ...p, collateral: p.collateral + toUsd(net) }, risk);
  const newLiqAlt = liqPriceLong({ ...p, collateral: p.collateral + toUsd(premium) }, risk);
  const reducedSize = sizeForLiq(p, newLiq, risk);
  const saleDepthVerified = bidDepthAtOrAbove(i.strike.yesBid, bid) >= n;
  if (!saleDepthVerified) warnings.push("Resting bids at the assumed sale price are not yet visible; the sale price and size are an estimate, not a quote.");
  const ask0 = i.strike.yesAsk[0].priceMicro;
  if (i.strike.yesBid.length && ask0 - i.strike.yesBid[0].priceMicro > 200_000n) warnings.push("The bid-ask spread is wide; the real round-trip cost may exceed the premium shown.");
  return {
    ok: true, contracts: n, cost: q.cost, buyFee: q.fee, premium, grossSale: gross, sellFee, netProceeds: net,
    extraMarginNeeded: need, coversTarget, currentLiq, newLiq,
    premiumPctOfMargin: (toUsd(premium) / p.collateral) * 100,
    newLiqIfPremiumAsMargin: newLiqAlt,
    reduceInstead: { sizeSol: reducedSize, pctClosed: (1 - reducedSize / p.sizeSol) * 100, liqPrice: liqPriceLong({ ...p, sizeSol: reducedSize }, risk) },
    avgAskMicro: q.avg, assumedSaleBidMicro: bid, saleDepthVerified, warnings,
  };
}

export function bidDepthAtOrAbove(bids: BookLevel[], floor: Micro): bigint {
  return bids.filter((l) => l.priceMicro >= floor).reduce((s, l) => s + l.qty, 0n);
}
