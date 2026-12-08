/**
 * `npm run replay` — regenerates public/replay.json from the fixed inputs in data/ (no network, no clock).
 * Deterministic: same inputs + same code => byte-identical output.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { Book, Candle, DEFAULTS, Episode, KMarket, Minute, Params, prepareSol, runEpisode, Prepared } from "../lib/replay-engine";

const ts = (s: string) => Math.floor(Date.parse(s) / 1000);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/* ---- load inputs ---- */
const solGz = readFileSync("data/sol/coinbase-SOL-USD-1m.csv.gz");
const minutesRaw: Minute[] = gunzipSync(solGz).toString().split("\n").slice(1).filter(Boolean).map((l) => {
  const [t, low, high, , close] = l.split(","); return { t: +t, low: +low, high: +high, close: +close };
});
const mj = readFileSync("data/kalshi/markets.json");
const meta = JSON.parse(mj.toString());
const inputHashes: Record<string, string> = { "data/sol/coinbase-SOL-USD-1m.csv.gz": sha(solGz), "data/kalshi/markets.json": sha(mj) };
const markets: KMarket[] = [];
for (const m of meta.markets) {
  const f = `data/kalshi/candles-${m.ticker}.json.gz`; let buf: Buffer;
  try { buf = readFileSync(f); } catch { continue; }
  inputHashes[f] = sha(buf);
  const d = JSON.parse(gunzipSync(buf).toString());
  const candles: Candle[] = d.rows.map((r: number[]) => ({ endTs: r[0], bidOpen: r[1], bidLow: r[2], bidClose: r[3], askClose: r[4], askHigh: r[5] }));
  candles.sort((a, b) => a.endTs - b.endTs);
  markets.push({ ticker: m.ticker, event: m.event, strike: m.strike, open: ts(m.open), close: ts(m.close), settlementTs: m.settlementTs ? ts(m.settlementTs) : null, result: m.result, candles });
}
const books = new Map(markets.map((m) => [m.ticker, new Book(m.candles)]));
const prep: Prepared = prepareSol(minutesRaw, DEFAULTS);
const dataEnd = prep.minutes[prep.minutes.length - 1].t;

const eventMeta = new Map<string, { horizon: number }>();
for (const m of meta.markets) eventMeta.set(m.event, { horizon: ts(m.expectedExpiration) });
const events = [...new Set(markets.map((m) => m.event))].sort();
const completeEvents = events.filter((e) => eventMeta.get(e)!.horizon <= dataEnd && markets.filter((m) => m.event === e).length >= 4);

/* ---- episodes ---- */
const LEVS = [3, 5, 10];
function runAll(p: Params, levs = LEVS): Episode[] {
  const out: Episode[] = [];
  for (const ev of completeEvents) {
    const ms = markets.filter((m) => m.event === ev), start = Math.min(...ms.map((m) => m.open)), horizon = eventMeta.get(ev)!.horizon;
    // entries at 12:00 UTC each day from the day after the event opens until 2 days before the horizon
    const day0 = Math.floor(start / 86400) * 86400 + 86400 + 12 * 3600;
    for (let t = day0; t < horizon - 2 * 86400; t += 86400) for (const L of levs) {
      const e = runEpisode(prep, ms, books, ev, horizon, t, L, p); if (e) out.push(e);
    }
  }
  return out;
}
const episodes = runAll(DEFAULTS);

/* ---- aggregation ---- */
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
const alive = (a: { liquidatedAt: number | null }) => a.liquidatedAt === null;

function summarize(eps: Episode[]) {
  const matched = eps.filter((e) => e.airbag.outcome !== "no_match");
  const noneLiq = eps.filter((e) => !alive(e.none));
  const out: Record<string, number> = {};
  for (const e of eps) out[e.airbag.outcome] = (out[e.airbag.outcome] ?? 0) + 1;
  const noMatchReasons: Record<string, number> = {}; for (const e of eps) if (e.airbag.outcome === "no_match") noMatchReasons[e.airbag.noMatchReason ?? "unknown"] = (noMatchReasons[e.airbag.noMatchReason ?? "unknown"] ?? 0) + 1;
  const first3 = matched.filter((e) => e.entryTs - Math.floor(e.entryTs / 86400) * 86400 >= 0 && (e.horizonTs - e.entryTs) / 86400 > 26);
  const credited = matched.filter((e) => e.airbag.creditTs !== null);
  const premiumSum = matched.reduce((s, e) => s + e.airbag.premium, 0);
  return {
    episodes: eps.length, matched: matched.length, noMatch: eps.length - matched.length,
    outcomes: out, noMatchReasons,
    noHedgeLiquidated: noneLiq.length,
    avoided: {
      airbag: noneLiq.filter((e) => alive(e.airbag)).length,
      margin: noneLiq.filter((e) => alive(e.margin)).length,
      expiryModel: noneLiq.filter((e) => alive(e.expiry)).length,
    },
    liquidatedByArm: { none: noneLiq.length, margin: eps.filter((e) => !alive(e.margin)).length, airbag: eps.filter((e) => !alive(e.airbag)).length, expiryModel: eps.filter((e) => !alive(e.expiry)).length },
    avgFinalWealth: { none: r2(mean(eps.map((e) => e.none.wealth))), margin: r2(mean(eps.map((e) => e.margin.wealth))), airbag: r2(mean(eps.map((e) => e.airbag.wealth))), expiryModel: r2(mean(eps.map((e) => e.expiry.wealth))) },
    medianFinalWealth: { none: r2(median(eps.map((e) => e.none.wealth))), margin: r2(median(eps.map((e) => e.margin.wealth))), airbag: r2(median(eps.map((e) => e.airbag.wealth))), expiryModel: r2(median(eps.map((e) => e.expiry.wealth))) },
    airbagBeatsMargin: eps.filter((e) => e.airbag.wealth > e.margin.wealth + 0.005).length,
    marginBeatsAirbag: eps.filter((e) => e.margin.wealth > e.airbag.wealth + 0.005).length,
    airbagBeatsNone: eps.filter((e) => e.airbag.wealth > e.none.wealth + 0.005).length,
    noneBeatsAirbag: eps.filter((e) => e.none.wealth > e.airbag.wealth + 0.005).length,
    airbagBeatsExpiryModel: eps.filter((e) => e.airbag.wealth > e.expiry.wealth + 0.005).length,
    expiryModelBeatsAirbag: eps.filter((e) => e.expiry.wealth > e.airbag.wealth + 0.005).length,
    avgPremiumPctOfMargin: r2(mean(matched.map((e) => (e.airbag.premium / (DEFAULTS.notional / e.leverage)) * 100))),
    avgPremiumPctOfMarginFullMonthCover: r2(mean(first3.map((e) => (e.airbag.premium / (DEFAULTS.notional / e.leverage)) * 100))),
    marginDeliveredPerPremiumDollar: premiumSum > 0 ? r2(credited.reduce((s, e) => s + e.airbag.saleNet, 0) / premiumSum) : null,
    creditedRescues: credited.length,
    avgMinutesCreditBeforeLiqWhenLate: r2(mean(matched.filter((e) => e.airbag.outcome === "too_late_liquidated" && e.airbag.minutesLiqToCredit !== null).map((e) => e.airbag.minutesLiqToCredit!))),
    wickBeforeTouch: matched.filter((e) => e.airbag.wickBeforeTouch).length,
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
  { key: "saved", title: "Airbag saves the position", rule: "Earliest 5x episode where the no-hedge position was liquidated, the same-$ margin position was liquidated, and Airbag credited margin in time and survived.", pick: () => first((e) => !alive(e.none) && !alive(e.margin) && e.airbag.outcome === "rescued_survived") },
  { key: "saved_margin_also", title: "Airbag saves it, but extra margin also would have", rule: "Earliest 5x episode where Airbag rescued and survived and the margin arm also survived.", pick: () => first((e) => !alive(e.none) && alive(e.margin) && e.airbag.outcome === "rescued_survived") },
  { key: "too_late", title: "Airbag arrives too late", rule: "Earliest 5x episode where Airbag was matched but the position was liquidated before the deposit was credited.", pick: () => first((e) => e.airbag.outcome === "too_late_liquidated") },
  { key: "margin_better", title: "Plain extra margin does better", rule: "The 5x episode with the largest final-wealth advantage of margin over Airbag.", pick: () => largest((e) => e.margin.wealth > e.airbag.wealth, (e) => e.margin.wealth - e.airbag.wealth) },
  { key: "expiry_better", title: "The expiry hedge (model-priced) does better", rule: "The 5x episode with the largest final-wealth advantage of the model-priced expiry hedge over Airbag.", pick: () => largest((e) => e.expiry.wealth > e.airbag.wealth, (e) => e.expiry.wealth - e.airbag.wealth) },
  { key: "worthless", title: "The premium expires worthless", rule: "Earliest 5x episode where Airbag bought, never alerted, and the market never touched.", pick: () => first((e) => e.airbag.outcome === "never_alerted_survived" && !e.airbag.touched) },
  { key: "not_needed", title: "Rescue deployed, but the position would have survived anyway", rule: "Earliest 5x episode with outcome deployed_not_needed_survived.", pick: () => first((e) => e.airbag.outcome === "deployed_not_needed_survived") },
  { key: "no_liquidity", title: "No rescue possible (no bid or market already closed)", rule: "Earliest 5x episode with outcome no_sale_possible_*.", pick: () => first((e) => e.airbag.outcome.startsWith("no_sale_possible")) },
  { key: "no_match", title: "No suitable contract", rule: "Earliest 5x episode where strike matching returned no suitable contract.", pick: () => first((e) => e.airbag.outcome === "no_match") },
];
const SERIES_STEP = 1800; // 30 minutes
function series(e: Episode) {
  const i0 = Math.floor((e.entryTs - prep.t0) / 60), iH = Math.floor((e.horizonTs - prep.t0) / 60), step = SERIES_STEP / 60;
  const t: number[] = [], px: number[] = [], lo: number[] = [], bid: (number | null)[] = [];
  const book = e.airbag.ticker ? books.get(e.airbag.ticker)! : null;
  for (let i = i0; i <= iH; i += step) {
    let l = Infinity; for (let j = i; j < Math.min(i + step, iH + 1); j++) l = Math.min(l, prep.minutes[j].low);
    t.push(prep.minutes[i].t); px.push(r2(prep.minutes[i].close)!); lo.push(r2(l)!);
    const c = book ? book.bidClose(prep.minutes[i].t) : null; bid.push(c ? c.v / 1e4 : null);
  }
  return { t, price: px, low: lo, kalshiBid: bid, stepSec: SERIES_STEP };
}
// tight 1-minute window around the decisive moment for the zoomed chart
function zoom(e: Episode) {
  const anchor = e.airbag.creditTs ?? e.airbag.alertTs ?? e.airbag.marketClosedTs ?? e.none.liquidatedAt ?? e.lowestTs;
  const a = Math.floor((anchor - 90 * 60 - prep.t0) / 60), b = Math.floor((anchor + 60 * 60 - prep.t0) / 60);
  const book = e.airbag.ticker ? books.get(e.airbag.ticker)! : null; const t: number[] = [], low: number[] = [], close: number[] = [], bid: (number | null)[] = [];
  for (let i = Math.max(0, a); i <= Math.min(prep.minutes.length - 1, b); i++) { const m = prep.minutes[i]; t.push(m.t); low.push(m.low); close.push(m.close); const c = book ? book.bidClose(m.t + 60) : null; bid.push(c ? c.v / 1e4 : null); }
  return { t, low, close, kalshiBid: bid };
}
const featured = FEATURED_RULES.map((f) => { const e = f.pick(); return e ? { key: f.key, title: f.title, rule: f.rule, episode: e, series: series(e), zoom: zoom(e) } : { key: f.key, title: f.title, rule: f.rule, episode: null, series: null, zoom: null }; });

/* ---- sensitivity (5x, all episodes) ---- */
const sensitivity: any[] = [];
for (const [label, tap, fill, dep] of [["instant (0s)", 0, 0, 0], ["fast (15s)", 5, 3, 7], ["default (35s)", 20, 5, 10], ["slow (2 min)", 60, 20, 40], ["very slow (5 min)", 180, 40, 80], ["15 min", 600, 100, 200]] as [string, number, number, number][]) {
  for (const slip of [0, 0.02, 0.05]) {
    const eps = runAll({ ...DEFAULTS, tapSec: tap, fillSec: fill, depositSec: dep, saleSlippage: slip }, [5]);
    const s = summarize(eps);
    sensitivity.push({ latency: label, totalLatencySec: tap + fill + dep, saleSlippage: slip, episodes: s.episodes, noHedgeLiquidated: s.noHedgeLiquidated, airbagAvoided: s.avoided.airbag, marginAvoided: s.avoided.margin, avgWealth: s.avgFinalWealth, tooLate: s.outcomes["too_late_liquidated"] ?? 0, rescuedSurvived: s.outcomes["rescued_survived"] ?? 0 });
  }
}

/* ---- all-episode table (compact) ---- */
const compact = episodes.map((e) => ({
  id: e.id, event: e.event, lev: e.leverage, entryTs: e.entryTs, entry: r2(e.entryPrice), liq: r2(e.originalLiq), low: r2(e.lowestPrice),
  outcome: e.airbag.outcome, strike: e.airbag.strike, askPaid: e.airbag.askPaid, n: e.airbag.contracts, premium: r2(e.airbag.premium),
  alert: e.airbag.alertTs, reason: e.airbag.alertReason, saleBid: r2(e.airbag.saleBid), net: r2(e.airbag.saleNet), credit: e.airbag.creditTs,
  liqAt: { none: e.none.liquidatedAt, margin: e.margin.liquidatedAt, airbag: e.airbag.liquidatedAt, expiryModel: e.expiry.liquidatedAt },
  wealth: { none: r2(e.none.wealth), margin: r2(e.margin.wealth), airbag: r2(e.airbag.wealth), expiryModel: r2(e.expiry.wealth) },
  wickBeforeTouch: e.airbag.wickBeforeTouch, why: e.airbag.noMatchReason,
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
  summary: byLeverage, months: monthTable, featured, sensitivity, episodes: compact,
};
mkdirSync("public", { recursive: true });
writeFileSync("public/replay.json", JSON.stringify(result));
console.log(`episodes=${episodes.length} events=${completeEvents.join(",")}`);
for (const [k, v] of Object.entries(byLeverage)) console.log(k, JSON.stringify({ n: v.episodes, matched: v.matched, noHedgeLiq: v.noHedgeLiquidated, avoided: v.avoided, outcomes: v.outcomes, avgW: v.avgFinalWealth }));
