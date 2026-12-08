/**
 * `npm run replay` — regenerates public/replay.json from the fixed inputs in data/ (no network, no clock).
 * Deterministic: same inputs + same code => byte-identical output.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { DEFAULTS, LEGACY_PARAMS, Episode, Params } from "../lib/replay-engine";
import { minutesRaw, meta, inputHashes, markets, books, prep, dataEnd, eventMeta, events, completeEvents, LEVS, runAll } from "./lib/load";

const episodes = runAll(DEFAULTS);

/* ---- aggregation ---- */
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
const alive = (a: { liquidatedAt: number | null }) => a.liquidatedAt === null;

function summarize(eps: Episode[]) {
  const matched = eps.filter((e) => e.wicklift.outcome !== "no_match");
  const noneLiq = eps.filter((e) => !alive(e.none));
  const out: Record<string, number> = {};
  for (const e of eps) out[e.wicklift.outcome] = (out[e.wicklift.outcome] ?? 0) + 1;
  const noMatchReasons: Record<string, number> = {}; for (const e of eps) if (e.wicklift.outcome === "no_match") noMatchReasons[e.wicklift.noMatchReason ?? "unknown"] = (noMatchReasons[e.wicklift.noMatchReason ?? "unknown"] ?? 0) + 1;
  const first3 = matched.filter((e) => e.entryTs - Math.floor(e.entryTs / 86400) * 86400 >= 0 && (e.horizonTs - e.entryTs) / 86400 > 26);
  const credited = matched.filter((e) => e.wicklift.creditTs !== null);
  const premiumSum = matched.reduce((s, e) => s + e.wicklift.premium, 0);
  return {
    episodes: eps.length, matched: matched.length, noMatch: eps.length - matched.length,
    outcomes: out, noMatchReasons,
    noHedgeLiquidated: noneLiq.length,
    avoided: {
      wicklift: noneLiq.filter((e) => alive(e.wicklift)).length,
      margin: noneLiq.filter((e) => alive(e.margin)).length,
      expiryModel: noneLiq.filter((e) => alive(e.expiry)).length,
    },
    liquidatedByArm: { none: noneLiq.length, margin: eps.filter((e) => !alive(e.margin)).length, wicklift: eps.filter((e) => !alive(e.wicklift)).length, expiryModel: eps.filter((e) => !alive(e.expiry)).length },
    avgFinalWealth: { none: r2(mean(eps.map((e) => e.none.wealth))), margin: r2(mean(eps.map((e) => e.margin.wealth))), wicklift: r2(mean(eps.map((e) => e.wicklift.wealth))), expiryModel: r2(mean(eps.map((e) => e.expiry.wealth))) },
    medianFinalWealth: { none: r2(median(eps.map((e) => e.none.wealth))), margin: r2(median(eps.map((e) => e.margin.wealth))), wicklift: r2(median(eps.map((e) => e.wicklift.wealth))), expiryModel: r2(median(eps.map((e) => e.expiry.wealth))) },
    wickliftBeatsMargin: eps.filter((e) => e.wicklift.wealth > e.margin.wealth + 0.005).length,
    marginBeatsWicklift: eps.filter((e) => e.margin.wealth > e.wicklift.wealth + 0.005).length,
    wickliftBeatsNone: eps.filter((e) => e.wicklift.wealth > e.none.wealth + 0.005).length,
    noneBeatsWicklift: eps.filter((e) => e.none.wealth > e.wicklift.wealth + 0.005).length,
    wickliftBeatsExpiryModel: eps.filter((e) => e.wicklift.wealth > e.expiry.wealth + 0.005).length,
    expiryModelBeatsWicklift: eps.filter((e) => e.expiry.wealth > e.wicklift.wealth + 0.005).length,
    avgPremiumPctOfMargin: r2(mean(matched.map((e) => (e.wicklift.premium / (DEFAULTS.notional / e.leverage)) * 100))),
    avgPremiumPctOfMarginFullMonthCover: r2(mean(first3.map((e) => (e.wicklift.premium / (DEFAULTS.notional / e.leverage)) * 100))),
    marginDeliveredPerPremiumDollar: premiumSum > 0 ? r2(credited.reduce((s, e) => s + e.wicklift.saleNet, 0) / premiumSum) : null,
    creditedRescues: credited.length,
    avgMinutesCreditBeforeLiqWhenLate: r2(mean(matched.filter((e) => e.wicklift.outcome === "too_late_liquidated" && e.wicklift.minutesLiqToCredit !== null).map((e) => e.wicklift.minutesLiqToCredit!))),
    wickBeforeTouch: matched.filter((e) => e.wicklift.wickBeforeTouch).length,
  };
}
const byLeverage: Record<string, ReturnType<typeof summarize>> = {};
for (const L of LEVS) byLeverage[`${L}x`] = summarize(episodes.filter((e) => e.leverage === L));

/* ---- months ---- */
const monthTable = completeEvents.map((ev) => {
  const ms = markets.filter((m) => m.event === ev), horizon = eventMeta.get(ev)!.horizon, start = Math.min(...ms.map((m) => m.open));
  const i0 = Math.floor((start - prep.t0) / 60), iH = Math.floor((horizon - prep.t0) / 60);
  let lo = Infinity, hi = 0; for (let i = i0; i <= iH; i++) { lo = Math.min(lo, prep.minutes[i].low); hi = Math.max(hi, prep.minutes[i].high); }
  const endPrice = prep.minutes[iH].close, startPrice = prep.minutes[i0].close;
  const touched = ms.filter((m) => m.result === "yes").sort((a, b) => a.strike - b.strike).map((m) => ({ strike: m.strike, closedAt: new Date(m.close * 1000).toISOString(), settledAt: m.settlementTs ? new Date(m.settlementTs * 1000).toISOString() : null }));
  const wick = touched.some((t) => endPrice > t.strike);
  return { event: ev, strikes: ms.map((m) => m.strike).sort((a, b) => a - b), startPrice: r2(startPrice), monthLow: r2(lo), monthHigh: r2(hi), endPrice: r2(endPrice), touchedStrikes: touched, wickMonth: wick,
    note: wick ? "A listed strike touched, then SOL ended the month above it (a wick month)." : touched.length ? "A strike touched and SOL stayed below it." : "No listed strike touched." };
});

/* ---- featured cases (5x, deterministic rule) ---- */
const five = episodes.filter((e) => e.leverage === 5);
const first = (f: (e: Episode) => boolean) => five.filter(f).sort((a, b) => a.entryTs - b.entryTs || a.id.localeCompare(b.id))[0];
const largest = (f: (e: Episode) => boolean, score: (e: Episode) => number) => five.filter(f).sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0];
const FEATURED_RULES: { key: string; title: string; rule: string; pick: () => Episode | undefined }[] = [
  { key: "saved", title: "Wicklift saves the position", rule: "Earliest 5x episode where the no-hedge position was liquidated, the same-$ margin position was liquidated, and Wicklift credited margin in time and survived.", pick: () => first((e) => !alive(e.none) && !alive(e.margin) && e.wicklift.outcome === "rescued_survived") },
  { key: "saved_margin_also", title: "Wicklift saves it, but extra margin also would have", rule: "Earliest 5x episode where Wicklift rescued and survived and the margin arm also survived.", pick: () => first((e) => !alive(e.none) && alive(e.margin) && e.wicklift.outcome === "rescued_survived") },
  { key: "too_late", title: "Wicklift arrives too late", rule: "Earliest 5x episode where Wicklift was matched but the position was liquidated before the deposit was credited.", pick: () => first((e) => e.wicklift.outcome === "too_late_liquidated") },
  { key: "margin_better", title: "Plain extra margin does better", rule: "The 5x episode with the largest final-wealth advantage of margin over Wicklift.", pick: () => largest((e) => e.margin.wealth > e.wicklift.wealth, (e) => e.margin.wealth - e.wicklift.wealth) },
  { key: "expiry_better", title: "The expiry hedge (model-priced) does better", rule: "The 5x episode with the largest final-wealth advantage of the model-priced expiry hedge over Wicklift.", pick: () => largest((e) => e.expiry.wealth > e.wicklift.wealth, (e) => e.expiry.wealth - e.wicklift.wealth) },
  { key: "worthless", title: "The premium expires worthless", rule: "Earliest 5x episode where Wicklift bought, never alerted, and the market never touched.", pick: () => first((e) => e.wicklift.outcome === "never_alerted_survived" && !e.wicklift.touched) },
  { key: "not_needed", title: "Rescue deployed, but the position would have survived anyway", rule: "Earliest 5x episode with outcome deployed_not_needed_survived.", pick: () => first((e) => e.wicklift.outcome === "deployed_not_needed_survived") },
  { key: "no_liquidity", title: "No rescue possible (no bid or market already closed)", rule: "Earliest 5x episode with outcome no_sale_possible_*.", pick: () => first((e) => e.wicklift.outcome.startsWith("no_sale_possible")) },
  { key: "no_match", title: "No suitable contract", rule: "Earliest 5x episode where strike matching returned no suitable contract.", pick: () => first((e) => e.wicklift.outcome === "no_match") },
];
const SERIES_STEP = 1800; // 30 minutes
function series(e: Episode) {
  const i0 = Math.floor((e.entryTs - prep.t0) / 60), iH = Math.floor((e.horizonTs - prep.t0) / 60), step = SERIES_STEP / 60;
  const t: number[] = [], px: number[] = [], lo: number[] = [], bid: (number | null)[] = [];
  const book = e.wicklift.ticker ? books.get(e.wicklift.ticker)! : null;
  for (let i = i0; i <= iH; i += step) {
    let l = Infinity; for (let j = i; j < Math.min(i + step, iH + 1); j++) l = Math.min(l, prep.minutes[j].low);
    t.push(prep.minutes[i].t); px.push(r2(prep.minutes[i].close)!); lo.push(r2(l)!);
    const c = book ? book.bidClose(prep.minutes[i].t) : null; bid.push(c ? c.v / 1e4 : null);
  }
  return { t, price: px, low: lo, kalshiBid: bid, stepSec: SERIES_STEP };
}
// tight 1-minute window around the decisive moment for the zoomed chart
function zoom(e: Episode) {
  const anchor = e.wicklift.creditTs ?? e.wicklift.alertTs ?? e.wicklift.marketClosedTs ?? e.none.liquidatedAt ?? e.lowestTs;
  const a = Math.floor((anchor - 90 * 60 - prep.t0) / 60), b = Math.floor((anchor + 60 * 60 - prep.t0) / 60);
  const book = e.wicklift.ticker ? books.get(e.wicklift.ticker)! : null; const t: number[] = [], low: number[] = [], close: number[] = [], bid: (number | null)[] = [];
  for (let i = Math.max(0, a); i <= Math.min(prep.minutes.length - 1, b); i++) { const m = prep.minutes[i]; t.push(m.t); low.push(m.low); close.push(m.close); const c = book ? book.bidClose(m.t + 60) : null; bid.push(c ? c.v / 1e4 : null); }
  return { t, low, close, kalshiBid: bid };
}
const featured = FEATURED_RULES.map((f) => { const e = f.pick(); return e ? { key: f.key, title: f.title, rule: f.rule, episode: e, series: series(e), zoom: zoom(e) } : { key: f.key, title: f.title, rule: f.rule, episode: null, series: null, zoom: null }; });

/* ---- sensitivity (5x, all episodes) ---- */
const sensitivity: any[] = [];
for (const [label, tap, fill, dep] of [["instant (0s)", 0, 0, 0], ["fast (15s)", 5, 3, 7], ["default (35s)", 20, 5, 10], ["slow (2 min)", 60, 20, 40], ["very slow (5 min)", 180, 40, 80], ["15 min", 600, 100, 200], ["1 hour", 2400, 400, 800], ["6 hours", 15000, 2400, 4200], ["12 hours", 30000, 4800, 8400], ["24 hours", 60000, 9600, 16800], ["36 hours", 90000, 14400, 25200]] as [string, number, number, number][]) {
  for (const slip of [0, 0.02, 0.05]) {
    const eps = runAll({ ...DEFAULTS, tapSec: tap, fillSec: fill, depositSec: dep, saleSlippage: slip }, [5]);
    const s = summarize(eps);
    sensitivity.push({ latency: label, totalLatencySec: tap + fill + dep, saleSlippage: slip, episodes: s.episodes, noHedgeLiquidated: s.noHedgeLiquidated, wickliftAvoided: s.avoided.wicklift, marginAvoided: s.avoided.margin, avgWealth: s.avgFinalWealth, tooLate: s.outcomes["too_late_liquidated"] ?? 0, rescuedSurvived: s.outcomes["rescued_survived"] ?? 0 });
  }
}

/* ---- robustness grid (all leverages) ---- */
const metrics = (eps: Episode[]) => { const s = summarize(eps); return { episodes: s.episodes, matched: s.matched, noHedgeLiquidated: s.noHedgeLiquidated, avoided: s.avoided, liquidatedByArm: s.liquidatedByArm, avgFinalWealth: s.avgFinalWealth }; };
const GRID: { id: string; group: string; label: string; p: Partial<Params> }[] = [
  { id: "headline", group: "Method", label: "Headline (corrected): strict alignment, 60 s quote and sale-bid freshness, 3.5 bps taker fee", p: {} },
  { id: "legacy", group: "Method", label: "As first published: 24 h quote freshness, no sale-bid age check, lookahead-prone alignment, no fee", p: { ...LEGACY_PARAMS } },
  { id: "fresh-15m", group: "Quote freshness", label: "Quotes and sale bid at most 15 min old", p: { maxQuoteAgeSec: 900, maxSaleBidAgeSec: 900 } },
  { id: "fresh-5m", group: "Quote freshness", label: "Quotes and sale bid at most 5 min old", p: { maxQuoteAgeSec: 300, maxSaleBidAgeSec: 300 } },
  { id: "fresh-24h", group: "Quote freshness", label: "Quotes up to 24 h old (original allowance), sale bid still at most 60 s", p: { maxQuoteAgeSec: 86400 } },
  { id: "fill-50", group: "Executable depth", label: "Only 50% of the contracts can be sold at the observed bid", p: { saleFillFraction: 0.5 } },
  { id: "fill-25", group: "Executable depth", label: "Only 25% can be sold", p: { saleFillFraction: 0.25 } },
  { id: "fill-10", group: "Executable depth", label: "Only 10% can be sold", p: { saleFillFraction: 0.1 } },
  { id: "slip-2c", group: "Slippage", label: "2c worse than the observed ask on entry and 2c worse than the observed bid on sale", p: { buySlippage: 0.02, saleSlippage: 0.02 } },
  { id: "slip-5c", group: "Slippage", label: "5c worse on entry and on sale", p: { buySlippage: 0.05, saleSlippage: 0.05 } },
  { id: "pessimistic", group: "Combined", label: "Pessimistic: 50% sellable, 2c slippage each way, 60 s freshness, 50% liquidation residual", p: { saleFillFraction: 0.5, buySlippage: 0.02, saleSlippage: 0.02, liqResidualFraction: 0.5 } },
  { id: "resid-50", group: "Liquidation residual", label: "Trader keeps only 50% of the equity-at-liquidation-price", p: { liqResidualFraction: 0.5 } },
  { id: "resid-0", group: "Liquidation residual", label: "Trader keeps nothing after liquidation", p: { liqResidualFraction: 0 } },
  { id: "nofee", group: "Fees", label: "No perp fee (to isolate the fee effect)", p: { perpTakerFeeBps: 0 } },
  { id: "expiry-independent", group: "Expiry comparator", label: "Expiry hedge picks its own $5-grid strike and own alert (no dependence on a matched touch contract)", p: { expiryMode: "independent" } },
];
const robustness = GRID.map((g) => { const eps = runAll({ ...DEFAULTS, ...g.p }); const o: Record<string, ReturnType<typeof metrics>> = {}; for (const L of LEVS) o[`${L}x`] = metrics(eps.filter((e) => e.leverage === L)); return { id: g.id, group: g.group, label: g.label, byLeverage: o }; });
const legacyEpisodes = runAll({ ...LEGACY_PARAMS });
const legacyMethod: Record<string, ReturnType<typeof summarize>> = {}; for (const L of LEVS) legacyMethod[`${L}x`] = summarize(legacyEpisodes.filter((e) => e.leverage === L));

/* ---- alert lead time: how long BEFORE the baseline liquidation does the rescue alert fire? ---- */
const q = (a: number[], f: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(f * (a.length - 1)))] : null);
const leadTimes: Record<string, unknown> = {};
for (const L of LEVS) {
  const eps = episodes.filter((e) => e.leverage === L && !alive(e.none));
  const withAlert = eps.filter((e) => e.wicklift.alertTs !== null && e.none.liquidatedAt !== null);
  const leads = withAlert.map((e) => Math.round((e.none.liquidatedAt! - e.wicklift.alertTs!) / 60)).sort((a, b) => a - b);
  const rescued = eps.filter((e) => e.wicklift.outcome === "rescued_survived").map((e) => Math.round((e.none.liquidatedAt! - e.wicklift.alertTs!) / 60)).sort((a, b) => a - b);
  const lateEps = eps.filter((e) => e.wicklift.outcome === "rescued_then_liquidated" || e.wicklift.outcome === "too_late_liquidated");
  leadTimes[`${L}x`] = {
    baselineLiquidations: eps.length, withAlertBeforeLiquidation: withAlert.length, noAlert: eps.length - withAlert.length,
    leadMinutes: { min: leads[0] ?? null, p25: q(leads, 0.25), median: q(leads, 0.5), p75: q(leads, 0.75), max: leads[leads.length - 1] ?? null },
    rescuedLeadMinutes: { min: rescued[0] ?? null, median: q(rescued, 0.5), max: rescued[rescued.length - 1] ?? null, n: rescued.length },
    wickliftStillLiquidatedAfterAlert: lateEps.length,
    outcomesAmongBaselineLiquidations: eps.reduce((m: Record<string, number>, e) => ((m[e.wicklift.outcome] = (m[e.wicklift.outcome] ?? 0) + 1), m), {}),
  };
}

/* ---- clustering: overlapping episodes ---- */
const byEvent = completeEvents.map((ev) => {
  const e5 = episodes.filter((e) => e.event === ev && e.leverage === 5), nl = e5.filter((e) => !alive(e.none));
  return { event: ev, episodes5x: e5.length, noHedgeLiquidated5x: nl.length, wickliftAvoided5x: nl.filter((e) => alive(e.wicklift)).length, marginAvoided5x: nl.filter((e) => alive(e.margin)).length };
});
const overlap = {
  entryCadence: "one entry per day at 12:00 UTC (NOT every 12 hours), from the day after an event opens until 2 days before its horizon",
  episodesPerLeverage: episodes.filter((e) => e.leverage === 5).length, independentMonths: completeEvents.length,
  monthsWithAnyBaselineLiquidation5x: byEvent.filter((b) => b.noHedgeLiquidated5x > 0).length,
  note: "Episodes within one month share the same horizon, strike set and most of the SOL path, so they are strongly dependent. Treat the evidence as roughly one observation per month (9), and the 21 liquidated 5x episodes as coming from the few months listed in byEvent, not as 21 independent trials.",
  byEvent,
};

/* ---- data quality (forward-filling and quote age) ---- */
const ageBuckets = { le60s: 0, le5m: 0, le1h: 0, le24h: 0, older: 0, none: 0 };
for (const e of episodes.filter((x) => x.leverage === 5)) for (const m of markets.filter((mm) => mm.open <= e.entryTs && e.entryTs < mm.close)) {
  const a = books.get(m.ticker)!.askClose(e.entryTs); if (!a) ageBuckets.none++; else if (a.ageSec <= 60) ageBuckets.le60s++; else if (a.ageSec <= 300) ageBuckets.le5m++; else if (a.ageSec <= 3600) ageBuckets.le1h++; else if (a.ageSec <= 86400) ageBuckets.le24h++; else ageBuckets.older++;
}
const dataQuality = {
  solMinutesObserved: minutesRaw.length, solMinutesAfterDensify: prep.minutes.length, solMinutesForwardFilled: prep.minutes.length - minutesRaw.length,
  solForwardFillNote: "Missing Coinbase minutes are filled flat at the previous close (no wick is invented, but a real low inside a gap would be missed).",
  kalshiAskAgeAtEntry: { pairs: Object.values(ageBuckets).reduce((a, b) => a + b, 0), ...ageBuckets, note: "Age of the last observed yes-ask for each (entry, open strike) pair at 5x entries. Kalshi candles are sparse; a null field means no observation and is carried forward only up to the freshness limit." },
};

/* ---- all-episode table (compact) ---- */
const compact = episodes.map((e) => ({
  id: e.id, event: e.event, lev: e.leverage, entryTs: e.entryTs, entry: r2(e.entryPrice), liq: r2(e.originalLiq), low: r2(e.lowestPrice),
  outcome: e.wicklift.outcome, strike: e.wicklift.strike, askPaid: e.wicklift.askPaid, n: e.wicklift.contracts, premium: r2(e.wicklift.premium),
  alert: e.wicklift.alertTs, reason: e.wicklift.alertReason, saleBid: r2(e.wicklift.saleBid), net: r2(e.wicklift.saleNet), credit: e.wicklift.creditTs,
  liqAt: { none: e.none.liquidatedAt, margin: e.margin.liquidatedAt, wicklift: e.wicklift.liquidatedAt, expiryModel: e.expiry.liquidatedAt },
  wealth: { none: r2(e.none.wealth), margin: r2(e.margin.wealth), wicklift: r2(e.wicklift.wealth), expiryModel: r2(e.expiry.wealth) },
  wickBeforeTouch: e.wicklift.wickBeforeTouch, why: e.wicklift.noMatchReason,
}));

const result = {
  schema: 1,
  generatedFrom: "data/ (fixed inputs). Regenerate with `npm run replay`. No network access, clock or randomness is used.",
  inputs: { sha256: inputHashes, solDataThrough: new Date(dataEnd * 1000).toISOString(), kalshiMarkets: markets.length, eventsIncluded: completeEvents, eventsExcluded: events.filter((e) => !completeEvents.includes(e)).map((e) => ({ event: e, reason: "Horizon after the last SOL observation (event still running)" })) },
  params: DEFAULTS,
  labels: {
    real: ["SOL 1-minute lows/closes (Coinbase Exchange SOL-USD)", "Kalshi KXSOLMINMON market metadata, close/settlement times and results", "Kalshi 1-minute yes bid/ask candles (top of book)"],
    modelled: ["Expiry hedge prices (zero-drift lognormal digital, trailing 14-day realized volatility, ±2c spread) — Kalshi publishes no monthly 'SOL above X at month end' history", "Order depth: only top-of-book is observed. Entry assumes the observed ask_high fills the whole size; sales assume the observed bid_low fills the whole size", "Latency: user tap 20s + fill 5s + deposit 10s are ASSUMPTIONS, not measurements (sensitivity grid below)", "Phoenix liquidation: documented margin formula with Coinbase prices, not Phoenix's mark price; funding ignored"],
    touchProxy: "Kalshi decides touches on CF Benchmarks SOLUSD_RTI trimmed means. Coinbase is used for the price path; the actual Kalshi close time (when it counted the touch) is read from the market itself.",
  },
  summary: byLeverage, legacyMethod, robustness, leadTimes, overlap, dataQuality, months: monthTable, featured, sensitivity, episodes: compact,
};
mkdirSync("public", { recursive: true });
writeFileSync("public/replay.json", JSON.stringify(result));
console.log(`episodes=${episodes.length} events=${completeEvents.join(",")}`);
for (const [k, v] of Object.entries(byLeverage)) console.log(k, JSON.stringify({ n: v.episodes, matched: v.matched, noHedgeLiq: v.noHedgeLiquidated, avoided: v.avoided, outcomes: v.outcomes, avgW: v.avgFinalWealth }));
