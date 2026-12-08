/**
 * Wick Replay engine. Pure and deterministic: no network, no clock, no randomness.
 * Inputs are fixed files under data/ (see scripts/fetch-data.ts); output is public/replay.json.
 *
 * Four arms get the SAME starting wealth (account margin + a $33 budget) and the SAME sell-early rule:
 *   1. none    — keep the $33 in the wallet, no protection.
 *   2. margin  — post the $33 as extra margin at entry.
 *   3. airbag  — buy the Kalshi "SOL below $K" touch contract, sell it on the alert, deposit proceeds as margin.
 *   4. expiry  — "SOL below $K at month end", sold at the same moment as Airbag. MODEL-PRICED (no Kalshi history exists).
 * Every episode is reported, including misses.
 */
import { SOL_RISK, liqPriceLong, equityAt } from "./liq";
import { pickStrike, StrikeQuote, BookLevel } from "./airbag";
import { kalshiTakerFee } from "./money";

export interface Minute { t: number; low: number; high: number; close: number }
export interface Candle { endTs: number; bidOpen: number; bidLow: number; bidClose: number; askClose: number; askHigh: number } // 1e-4 USD; -1 null
export interface KMarket { ticker: string; event: string; strike: number; open: number; close: number; settlementTs: number | null; result: "yes" | "no" | string; candles: Candle[] }
export interface Params {
  notional: number; budget: number;
  alertBid: number; alertProximityPct: number; bufferPct: number; headroomPct: number;
  tapSec: number; fillSec: number; depositSec: number;
  expirySpread: number; expiryVolDays: number;
  /** Extra per-contract haircut applied to every observed Kalshi sale bid (depth is unobserved). */
  saleSlippage: number;
}
export const DEFAULTS: Params = {
  notional: 1000, budget: 33, alertBid: 0.85, alertProximityPct: 2, bufferPct: 3, headroomPct: 1,
  tapSec: 20, fillSec: 5, depositSec: 10, expirySpread: 0.02, expiryVolDays: 14, saleSlippage: 0.0,
};

export type Outcome =
  | "no_match" | "rescued_survived" | "rescued_then_liquidated" | "too_late_liquidated" | "deployed_not_needed_survived"
  | "never_alerted_survived" | "no_sale_possible_liquidated" | "no_sale_possible_survived";

export interface ArmResult {
  wealth: number; liquidatedAt: number | null; liqPrice: number; accountEnd: number; cashEnd: number;
}
export interface Episode {
  id: string; event: string; leverage: number; entryTs: number; entryPrice: number; horizonTs: number; endPrice: number;
  lowestPrice: number; lowestTs: number;
  originalLiq: number;
  none: ArmResult; margin: ArmResult;
  airbag: ArmResult & {
    outcome: Outcome; ticker: string | null; strike: number | null; contracts: number; premium: number; askPaid: number | null;
    alertTs: number | null; alertReason: "bid" | "proximity" | null; saleTs: number | null; saleBid: number | null; saleNet: number; creditTs: number | null;
    marketClosedTs: number | null; settlementTs: number | null; touched: boolean; newLiq: number | null;
    wickBeforeTouch: boolean; noMatchReason: string | null; payoutAtSettlement: number;
    minutesLiqToCredit: number | null;
  };
  expiry: ArmResult & { model: true; priceAtEntry: number | null; saleBid: number | null; settledYes: boolean | null; contracts: number };
}

/* ------------------------------------------------------------------ helpers */
const D = (x: number) => x / 1e4; // 1e-4 USD -> USD
/**
 * Kalshi candlesticks are sparse and a null field means "no observation in this period" (not "empty book").
 * Bid and ask are therefore forward-filled independently from their last real observation; callers get the age
 * of that observation and decide whether it is fresh enough. Ask 1.0000 / bid 0.0000 mean nothing is offered/bid.
 */
export class Book {
  private bids: Candle[]; private asks: Candle[];
  constructor(rows: Candle[]) { this.bids = rows.filter((r) => r.bidClose >= 0); this.asks = rows.filter((r) => r.askClose >= 0); }
  private static idx(a: Candle[], t: number, strictAfter: boolean): number {
    let lo = 0, hi = a.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; const ok = strictAfter ? a[m].endTs > t : a[m].endTs <= t; if (ok) { if (strictAfter) { r = m; hi = m - 1; } else { r = m; lo = m + 1; } } else if (strictAfter) lo = m + 1; else hi = m - 1; }
    return r;
  }
  /** Last observed best bid (1e-4 USD) at t with its age in seconds; null if never observed. */
  bidClose(t: number): { v: number; ageSec: number } | null { const i = Book.idx(this.bids, t, false); return i < 0 ? null : { v: this.bids[i].bidClose, ageSec: t - this.bids[i].endTs }; }
  askClose(t: number): { v: number; ageSec: number } | null { const i = Book.idx(this.asks, t, false); return i < 0 ? null : { v: this.asks[i].askClose, ageSec: t - this.asks[i].endTs }; }
  /** Conservative sellable bid at t (1e-4 USD): worse of the last observed bid and the lowest bid in the minute containing t. 0 when none. */
  bidAt(t: number): number {
    const a = this.bidClose(t)?.v ?? 0; const j = Book.idx(this.bids, t, true);
    if (j < 0 || this.bids[j].endTs - t > 60) return a;
    return Math.min(a, this.bids[j].bidLow >= 0 ? this.bids[j].bidLow : a);
  }
  /** Conservative buy price at t (1e-4 USD): worse of the last observed ask and the highest ask in the minute containing t. -1 when none. */
  askAt(t: number): number {
    const a = this.askClose(t)?.v ?? -1; if (a < 0) return -1; const j = Book.idx(this.asks, t, true);
    if (j < 0 || this.asks[j].endTs - t > 60) return a;
    return Math.max(a, this.asks[j].askHigh >= 0 ? this.asks[j].askHigh : a);
  }
}
/** Quotes older than this are treated as absent when matching/pricing historically (live app uses 60 s). */
export const MAX_QUOTE_AGE_SEC = 24 * 3600;
const lv = (p: number, q: number): BookLevel => ({ priceMicro: BigInt(Math.round(p * 1e6)), qty: BigInt(q) });

function phi(x: number): number { // Abramowitz-Stegun normal CDF
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}
/** Zero-drift lognormal probability that spot ends below K. */
export function probBelow(S: number, K: number, sigmaPerSqrtSec: number, secsLeft: number): number {
  if (secsLeft <= 0) return S < K ? 1 : 0;
  const v = sigmaPerSqrtSec * Math.sqrt(secsLeft);
  return phi((Math.log(K / S) + 0.5 * v * v) / v);
}

export interface Prepared { minutes: Minute[]; t0: number; vol: (ts: number) => number }
/** Dense minute series (gaps forward-filled) plus a trailing-realized-vol function (per sqrt second, from hourly closes). */
export function prepareSol(raw: Minute[], p: Params): Prepared {
  const t0 = raw[0].t, n = Math.floor((raw[raw.length - 1].t - t0) / 60) + 1;
  const minutes: Minute[] = new Array(n); let j = 0, prev = raw[0].close;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * 60;
    if (raw[j] && raw[j].t === t) { minutes[i] = raw[j]; prev = raw[j].close; j++; } else minutes[i] = { t, low: prev, high: prev, close: prev };
  }
  const hourly: number[] = []; for (let i = 59; i < n; i += 60) hourly.push(minutes[i].close);
  const logRet = hourly.slice(1).map((c, i) => Math.log(c / hourly[i]));
  const cum = [0], cum2 = [0]; for (const r of logRet) { cum.push(cum[cum.length - 1] + r); cum2.push(cum2[cum2.length - 1] + r * r); }
  const vol = (ts: number) => {
    const hi = Math.min(logRet.length, Math.max(2, Math.floor((ts - t0) / 3600))); const w = p.expiryVolDays * 24; const lo = Math.max(0, hi - w);
    const k = hi - lo; if (k < 2) return 0.00003;
    const m = (cum[hi] - cum[lo]) / k, v = (cum2[hi] - cum2[lo]) / k - m * m;
    return Math.sqrt(Math.max(v, 1e-10) / 3600); // per sqrt(second)
  };
  return { minutes, t0, vol };
}

/* ------------------------------------------------------------------ one episode */
interface Sim { liqAt: number | null; accountEnd: number; creditApplied: boolean; lowest: number; lowestTs: number }

/**
 * Walk minutes [startIdx, endIdx) with a possible single collateral credit at creditTs.
 * Liquidation uses the minute LOW and is assumed to occur at the START of the minute (conservative against rescues).
 */
function walk(prep: Prepared, startIdx: number, endIdx: number, notional: number, entry: number, collateral: number,
  credit: { ts: number; amount: number } | null): { liqAt: number | null; collateralEnd: number; credited: boolean } {
  const q = notional / entry; let c = collateral, credited = false;
  let liq = liqPriceLong({ sizeSol: q, entry, collateral: c });
  for (let i = startIdx; i < endIdx; i++) {
    const m = prep.minutes[i];
    if (credit && !credited && m.t >= credit.ts) { c += credit.amount; credited = true; liq = liqPriceLong({ sizeSol: q, entry, collateral: c }); }
    if (m.low <= liq) return { liqAt: m.t, collateralEnd: c, credited };
  }
  return { liqAt: null, collateralEnd: c, credited };
}

function settle(arm: { liqAt: number | null; collateralEnd: number }, notional: number, entry: number, endPrice: number, liqPriceAtEnd: number): number {
  const q = notional / entry;
  if (arm.liqAt !== null) return Math.max(0, equityAt({ sizeSol: q, entry, collateral: arm.collateralEnd }, liqPriceAtEnd)); // residual ≈ maintenance margin at the liquidation price
  return Math.max(0, equityAt({ sizeSol: q, entry, collateral: arm.collateralEnd }, endPrice));
}

export function runEpisode(prep: Prepared, markets: KMarket[], books: Map<string, Book>, event: string, horizonTs: number,
  entryTs: number, leverage: number, p: Params): Episode | null {
  const i0 = Math.floor((entryTs - prep.t0) / 60), iH = Math.floor((horizonTs - prep.t0) / 60);
  if (i0 < 0 || iH >= prep.minutes.length || iH <= i0) return null;
  const entry = prep.minutes[i0].close, C = p.notional / leverage, Q = p.notional / entry;
  const posOrig = { sizeSol: Q, entry, collateral: C };
  const originalLiq = liqPriceLong(posOrig);
  const liqAfter = (collateral: number) => liqPriceLong({ sizeSol: Q, entry, collateral });
  const endPrice = prep.minutes[iH].close;
  let lowest = Infinity, lowestTs = entryTs; for (let i = i0; i <= iH; i++) if (prep.minutes[i].low < lowest) { lowest = prep.minutes[i].low; lowestTs = prep.minutes[i].t; }

  // arm 1: none
  const w1 = walk(prep, i0, iH + 1, p.notional, entry, C, null);
  const none: ArmResult = { liquidatedAt: w1.liqAt, liqPrice: originalLiq, accountEnd: settle(w1, p.notional, entry, endPrice, originalLiq), cashEnd: p.budget, wealth: 0 };
  none.wealth = none.accountEnd + none.cashEnd;
  // arm 2: margin
  const C2 = C + p.budget, liq2 = liqAfter(C2), w2 = walk(prep, i0, iH + 1, p.notional, entry, C2, null);
  const margin: ArmResult = { liquidatedAt: w2.liqAt, liqPrice: liq2, accountEnd: settle(w2, p.notional, entry, endPrice, liq2), cashEnd: 0, wealth: 0 };
  margin.wealth = margin.accountEnd;

  // strike matching at entry from observed books (ask_high = conservative buy price; no depth is observed)
  const open = markets.filter((m) => m.open <= entryTs && entryTs < m.close);
  const quotes: StrikeQuote[] = [];
  for (const m of open) {
    const bk = books.get(m.ticker)!, ac = bk.askClose(entryTs), bc = bk.bidClose(entryTs);
    const ask = ac && ac.ageSec <= MAX_QUOTE_AGE_SEC && bk.askAt(entryTs) >= 0 ? D(bk.askAt(entryTs)) : null;
    const bid = bc && bc.ageSec <= MAX_QUOTE_AGE_SEC ? D(bc.v) : 0;
    quotes.push({
      ticker: m.ticker, strikeUsd: m.strike, status: "open", quotedAtMs: entryTs * 1000,
      yesBid: bid > 0 ? [lv(bid, 100000)] : [], yesAsk: ask !== null && ask > 0 && ask < 1 ? [lv(ask, 100000)] : [], executable: true,
    });
  }
  const pick = pickStrike(originalLiq, quotes, { markPrice: entry, nowMs: entryTs * 1000, bufferPct: p.bufferPct, minHeadroomPct: p.headroomPct, minBidDepth: 0n, maxAgeMs: Infinity });
  const base = { id: `${event}@${entryTs}x${leverage}`, event, leverage, entryTs, entryPrice: entry, horizonTs, endPrice, lowestPrice: lowest, lowestTs, originalLiq, none, margin };

  const emptyArm = (reason: string | null): Episode["airbag"] => ({
    ...none, wealth: none.wealth, outcome: "no_match", ticker: null, strike: null, contracts: 0, premium: 0, askPaid: null, alertTs: null, alertReason: null, saleTs: null, saleBid: null,
    saleNet: 0, creditTs: null, marketClosedTs: null, settlementTs: null, touched: false, newLiq: null, wickBeforeTouch: false, noMatchReason: reason, payoutAtSettlement: 0, minutesLiqToCredit: null,
  });
  if (!pick.ok) {
    return { ...base, airbag: emptyArm(pick.code), expiry: { ...none, model: true, priceAtEntry: null, saleBid: null, settledYes: null, contracts: 0 } };
  }
  const mk = markets.find((m) => m.ticker === pick.strike.ticker)!, book = books.get(mk.ticker)!, K = mk.strike;
  const askPaid = Number(pick.strike.yesAsk[0].priceMicro) / 1e6;
  // contracts purchasable with the budget (cost + fee)
  let N = Math.floor(p.budget / askPaid);
  const premiumOf = (n: number) => n * askPaid + Number(kalshiTakerFee(BigInt(n), BigInt(Math.round(askPaid * 1e6)))) / 1e6;
  while (N > 0 && premiumOf(N) > p.budget) N--;
  if (N <= 0) return { ...base, airbag: emptyArm("budget_too_small"), expiry: { ...none, model: true, priceAtEntry: null, saleBid: null, settledYes: null, contracts: 0 } };
  const premium = premiumOf(N), cash0 = p.budget - premium;

  // watch for the alert from entry; the alert is evaluated at the END of each minute (no lookahead)
  let alertIdx = -1, alertReason: "bid" | "proximity" | null = null;
  const closeTs = mk.close;
  let origLiqIdx = -1; { const w = walk(prep, i0, iH + 1, p.notional, entry, C, null); if (w.liqAt !== null) origLiqIdx = Math.floor((w.liqAt - prep.t0) / 60); }
  for (let i = i0 + 1; i <= iH; i++) {
    const m = prep.minutes[i], endT = m.t + 60;
    if (endT > closeTs) break; // market no longer tradable: alert cannot lead to a sale
    if (origLiqIdx >= 0 && i > origLiqIdx) break;
    const bc = book.bidClose(endT);
    if (bc && bc.ageSec <= MAX_QUOTE_AGE_SEC && D(bc.v) >= p.alertBid) { alertIdx = i; alertReason = "bid"; break; }
    if (m.close <= K * (1 + p.alertProximityPct / 100)) { alertIdx = i; alertReason = "proximity"; break; }
  }
  const marketResolvedYes = mk.result === "yes", settlementTs = mk.settlementTs ?? closeTs;
  let airbag: Episode["airbag"]; let saleTsForExpiry: number | null = null;
  const touched = marketResolvedYes && closeTs <= horizonTs;
  const closedTs = marketResolvedYes ? closeTs : null;

  const finish = (w: { liqAt: number | null; collateralEnd: number; credited: boolean }, o: Partial<Episode["airbag"]>, cashEnd: number, liqNow: number): Episode["airbag"] => {
    const acct = settle(w, p.notional, entry, endPrice, liqNow);
    const a = { ...emptyArm(null), ...o, liquidatedAt: w.liqAt, liqPrice: liqNow, accountEnd: acct, cashEnd, wealth: acct + cashEnd } as Episode["airbag"];
    return a;
  };
  const common = { ticker: mk.ticker, strike: K, contracts: N, premium, askPaid, marketClosedTs: closedTs, settlementTs: marketResolvedYes ? settlementTs : null, touched };

  if (alertIdx < 0) {
    // never alerted -> contracts held; if the market touched and closed we could still be paid at settlement (late cash, not rescue)
    const w = walk(prep, i0, iH + 1, p.notional, entry, C, null);
    const payout = marketResolvedYes ? N : 0;
    const wickBefore = w.liqAt !== null && (!marketResolvedYes || w.liqAt < closeTs);
    airbag = finish(w, { ...common, outcome: w.liqAt !== null ? "too_late_liquidated" : "never_alerted_survived", wickBeforeTouch: wickBefore, payoutAtSettlement: payout, noMatchReason: null }, cash0 + payout, originalLiq);
    if (w.liqAt !== null) airbag.minutesLiqToCredit = null;
  } else {
    const tAlert = prep.minutes[alertIdx].t + 60, tSale = tAlert + p.tapSec;
    saleTsForExpiry = tSale;
    const tradable = tSale < closeTs;
    const bid = tradable ? Math.max(0, D(book.bidAt(tSale)) - p.saleSlippage) : 0;
    if (!tradable || bid <= 0.01) {
      // cannot sell: closed or no bid -> falls back to settlement payout (late)
      const w = walk(prep, i0, iH + 1, p.notional, entry, C, marketResolvedYes ? { ts: settlementTs + p.tapSec + p.depositSec, amount: N } : null);
      const credited = w.credited;
      const liqNow = originalLiq;
      airbag = finish(w, { ...common, outcome: w.liqAt !== null ? "no_sale_possible_liquidated" : "no_sale_possible_survived", alertTs: tAlert, alertReason, wickBeforeTouch: w.liqAt !== null && !marketResolvedYes, payoutAtSettlement: credited ? 0 : (marketResolvedYes ? N : 0), creditTs: credited ? settlementTs + p.tapSec + p.depositSec : null }, cash0 + (credited ? 0 : (marketResolvedYes ? N : 0)), liqNow);
    } else {
      const gross = N * bid, fee = Number(kalshiTakerFee(BigInt(N), BigInt(Math.round(bid * 1e6)))) / 1e6, net = gross - fee;
      const creditTs = tSale + p.fillSec + p.depositSec;
      const w = walk(prep, i0, iH + 1, p.notional, entry, C, { ts: creditTs, amount: net });
      const newLiq = liqAfter(C + net);
      const survivedOrig = origLiqIdx < 0;
      let outcome: Outcome;
      if (w.liqAt !== null) outcome = w.credited ? "rescued_then_liquidated" : "too_late_liquidated";
      else outcome = survivedOrig ? "deployed_not_needed_survived" : "rescued_survived";
      const liqNow = w.credited ? newLiq : originalLiq;
      airbag = finish(w, { ...common, outcome, alertTs: tAlert, alertReason, saleTs: tSale, saleBid: bid, saleNet: net, creditTs: w.credited ? creditTs : null, newLiq,
        wickBeforeTouch: outcome === "too_late_liquidated" && !touched, payoutAtSettlement: 0, minutesLiqToCredit: w.liqAt !== null ? Math.round((creditTs - w.liqAt) / 60) : null },
        cash0 + (w.credited ? 0 : net), liqNow);
    }
  }

  // arm 4: expiry hedge (MODEL), same strike, same sale moment, same latency
  const sigma = prep.vol(entryTs), secsToEnd = (t: number) => horizonTs - t;
  const pEntry = probBelow(entry, K, sigma, secsToEnd(entryTs));
  const eAsk = Math.min(0.99, Math.max(0.01, Math.ceil((pEntry + p.expirySpread) * 100) / 100));
  let eN = Math.floor(p.budget / eAsk); const ePrem = (n: number) => n * eAsk + Number(kalshiTakerFee(BigInt(n), BigInt(Math.round(eAsk * 1e6)))) / 1e6; while (eN > 0 && ePrem(eN) > p.budget) eN--;
  let expiry: Episode["expiry"];
  if (eN <= 0) expiry = { ...none, model: true, priceAtEntry: pEntry, saleBid: null, settledYes: null, contracts: 0 };
  else {
    const eCash0 = p.budget - ePrem(eN); const settledYes = endPrice < K;
    if (saleTsForExpiry !== null) {
      const ti = Math.min(iH, Math.floor((saleTsForExpiry - prep.t0) / 60)), S = prep.minutes[ti].close;
      const bid = Math.max(0, Math.floor((probBelow(S, K, sigma, secsToEnd(saleTsForExpiry)) - p.expirySpread) * 100) / 100);
      const net = eN * bid - Number(kalshiTakerFee(BigInt(eN), BigInt(Math.round(bid * 1e6)))) / 1e6;
      const creditTs = saleTsForExpiry + p.fillSec + p.depositSec;
      const w = walk(prep, i0, iH + 1, p.notional, entry, C, { ts: creditTs, amount: net });
      const liqNow = w.credited ? liqAfter(C + net) : originalLiq, acct = settle(w, p.notional, entry, endPrice, liqNow);
      expiry = { model: true, priceAtEntry: pEntry, saleBid: bid, settledYes, contracts: eN, liquidatedAt: w.liqAt, liqPrice: liqNow, accountEnd: acct, cashEnd: eCash0 + (w.credited ? 0 : net), wealth: acct + eCash0 + (w.credited ? 0 : net) };
    } else {
      const w = walk(prep, i0, iH + 1, p.notional, entry, C, null), acct = settle(w, p.notional, entry, endPrice, originalLiq);
      const payout = settledYes ? eN : 0;
      expiry = { model: true, priceAtEntry: pEntry, saleBid: null, settledYes, contracts: eN, liquidatedAt: w.liqAt, liqPrice: originalLiq, accountEnd: acct, cashEnd: eCash0 + payout, wealth: acct + eCash0 + payout };
    }
  }
  return { ...base, airbag, expiry };
}
