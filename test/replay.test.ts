import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Book, Candle, DEFAULTS, LEGACY_PARAMS, KMarket, Minute, prepareSol, runEpisode, probBelow } from "@/lib/replay-engine";

const T0 = 1_780_000_000 - (1_780_000_000 % 60);
/** Build a SOL minute path from [minuteOffset, price] anchors (linear between; low = min of ends). */
function path(anchors: [number, number][], n: number): Minute[] {
  const out: Minute[] = [];
  for (let i = 0; i < n; i++) {
    let k = 0; while (k < anchors.length - 1 && anchors[k + 1][0] <= i) k++;
    const [a, pa] = anchors[k], [b, pb] = anchors[Math.min(k + 1, anchors.length - 1)];
    const px = b === a ? pa : pa + ((pb - pa) * (i - a)) / (b - a);
    out.push({ t: T0 + i * 60, low: px, high: px, close: px });
  }
  return out;
}
const c = (min: number, bid: number, ask: number, bidLow = bid): Candle => ({ endTs: T0 + min * 60, bidOpen: Math.round(bid * 1e4), bidLow: Math.round(bidLow * 1e4), bidClose: Math.round(bid * 1e4), askClose: Math.round(ask * 1e4), askHigh: Math.round(ask * 1e4) });
const mkt = (strike: number, candles: Candle[], close = T0 + 100_000 * 60, result = "no"): KMarket => ({ ticker: `K-${strike}`, event: "E", strike, open: T0 - 3600, close, settlementTs: close + 1800, result, candles });
// The mechanics below were written against the originally published (lenient) method, so they pin LEGACY_PARAMS. Corrected-method behaviour has its own tests further down.
const P = { ...LEGACY_PARAMS, tapSec: 20, fillSec: 5, depositSec: 10 };

// 5x long entered at $100: liq ~ $81.6; strike $85 chosen (>= 81.6*1.03 = 84.1, < 99)
const flat = (n: number) => path([[0, 100], [n, 100]], n);

describe("runEpisode mechanics", () => {
  it("wicklift credits margin before liquidation and the position survives a later dip", () => {
    // price slides to 86 (alert by proximity: 86 <= 85*1.02=86.7) then craters to 80 later
    const sol = path([[0, 100], [600, 86], [900, 86], [1000, 79], [1400, 100]], 1500);
    const m = mkt(85, [c(0, 0.2, 0.3), c(570, 0.6, 0.62)]); // a real bid of 0.60 is visible BEFORE the alert
    const prep = prepareSol(sol, P); const books = new Map([[m.ticker, new Book(m.candles)]]);
    const e = runEpisode(prep, [m], books, "E", T0 + 1499 * 60, T0, 5, P)!;
    expect(e.originalLiq).toBeGreaterThan(81); expect(e.originalLiq).toBeLessThan(82);
    expect(e.none.liquidatedAt).not.toBeNull();            // no hedge: price 79 < liq
    expect(e.wicklift.outcome).toBe("rescued_survived");
    expect(e.wicklift.liquidatedAt).toBeNull();
    expect(e.wicklift.creditTs! - e.wicklift.alertTs!).toBe(P.tapSec + P.fillSec + P.depositSec);
    expect(e.wicklift.newLiq!).toBeLessThan(e.originalLiq);
  });
  it("is too late when the price gaps through liquidation before the deposit lands", () => {
    // alert condition met at minute 600 (price 86); the very next minute the price is 70 (< liq) — liquidated before credit
    const sol = path([[0, 100], [599, 100], [600, 86], [601, 70], [1500, 70]], 1500);
    const m = mkt(85, [c(0, 0.2, 0.3), c(590, 0.6, 0.62)]);
    const prep = prepareSol(sol, P); const books = new Map([[m.ticker, new Book(m.candles)]]);
    const e = runEpisode(prep, [m], books, "E", T0 + 1499 * 60, T0, 5, P)!;
    expect(e.wicklift.outcome).toBe("too_late_liquidated"); expect(e.wicklift.liquidatedAt).not.toBeNull();
    // proceeds are kept as cash, not lost
    expect(e.wicklift.cashEnd).toBeGreaterThan(e.wicklift.premium * 0); expect(e.wicklift.wealth).toBeGreaterThan(0);
  });
  it("reports 'no_match' with the reason when the strikes cannot protect (liq too close to price)", () => {
    const m = mkt(60, [c(0, 0.1, 0.2)]);
    const prep = prepareSol(flat(300), P); const e = runEpisode(prep, [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 299 * 60, T0, 5, P)!;
    expect(e.wicklift.outcome).toBe("no_match"); expect(e.wicklift.noMatchReason).toBe("no_strike_above_liq");
    expect(e.wicklift.wealth).toBe(e.none.wealth); // unspent budget stays with the user
  });
  it("a missing ask means no purchase (no invented price)", () => {
    const m = mkt(85, [c(0, 0.2, 0.3), { ...c(1, 0.2, 0.3), askClose: -1, askHigh: -1 }]);
    // ask rows with -1 are ignored (null = no observation); the earlier real ask stands
    const prep = prepareSol(flat(300), P); const e = runEpisode(prep, [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 299 * 60, T0 + 120, 5, P)!;
    expect(e.wicklift.askPaid).toBeCloseTo(0.3, 6);
    const none = mkt(85, [c(0, 0.2, 0.3)].map((x) => ({ ...x, askClose: -1, askHigh: -1 })));
    const e2 = runEpisode(prep, [none], new Map([[none.ticker, new Book(none.candles)]]), "E", T0 + 299 * 60, T0 + 120, 5, P)!;
    expect(e2.wicklift.outcome).toBe("no_match"); expect(e2.wicklift.noMatchReason).toBe("no_ask");
  });
  it("same-budget margin arm: liquidation price is lower than no-hedge and unspent budget accounting is exact", () => {
    const m = mkt(85, [c(0, 0.2, 0.3)]); const prep = prepareSol(flat(300), P);
    const e = runEpisode(prep, [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 299 * 60, T0, 5, P)!;
    expect(e.margin.liqPrice).toBeLessThan(e.none.liqPrice);
    expect(e.none.wealth).toBeCloseTo(200 + 33, 6); expect(e.margin.wealth).toBeCloseTo(233, 6); // flat price, nobody liquidated
    expect(e.wicklift.wealth).toBeLessThan(e.none.wealth); // premium is a real cost when nothing happens
  });
  it("market that closes between the alert and the user's tap cannot be sold; payout arrives only at settlement", () => {
    // alert fires at the end of minute 599 (price 86 <= 85*1.02); Kalshi closes the market 10 s later, before the 20 s tap completes
    const sol = path([[0, 100], [598, 100], [599, 86], [1500, 86]], 1500);
    const closeTs = T0 + 600 * 60 + 10;
    const m = mkt(85, [c(0, 0.2, 0.3), c(570, 0.5, 0.52)], closeTs, "yes");
    const prep = prepareSol(sol, P); const e = runEpisode(prep, [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 1499 * 60, T0, 5, P)!;
    expect(e.wicklift.outcome).toBe("no_sale_possible_survived");
    expect(e.wicklift.saleBid).toBeNull(); expect(e.wicklift.saleTs).toBeNull();
    expect(e.wicklift.creditTs).toBe(closeTs + 1800 + P.tapSec + P.depositSec); // settlement-delivered, not instant
  });
  it("a high bid seen before the close triggers the alert and a real sale at that bid", () => {
    const sol = path([[0, 100], [598, 100], [599, 86], [1500, 86]], 1500);
    const m = mkt(85, [c(0, 0.2, 0.3), c(590, 0.9, 0.95)], T0 + 600 * 60 + 10, "yes");
    const prep = prepareSol(sol, P); const e = runEpisode(prep, [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 1499 * 60, T0, 5, P)!;
    expect(e.wicklift.alertReason).toBe("bid"); expect(e.wicklift.saleBid).toBeCloseTo(0.9, 6); expect(e.wicklift.saleNet).toBeGreaterThan(0);
  });
});
describe("corrected-method behaviour (strict freshness, alignment, depth, independent expiry)", () => {
  const S = { ...DEFAULTS, tapSec: 20, fillSec: 5, depositSec: 10 };
  const slide = path([[0, 100], [600, 86], [900, 86], [1000, 79], [1400, 100]], 1500);
  it("a sale bid older than the freshness limit is NOT a sellable price (legacy would have sold at it)", () => {
    const m = mkt(85, [c(0, 0.2, 0.3), c(570, 0.6, 0.62)]); // last bid observed ~30 min before the sale
    const run = (pp: typeof P) => runEpisode(prepareSol(slide, pp), [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 1499 * 60, T0 + 60, 5, pp)!;
    expect(run(P).wicklift.saleBid).toBeCloseTo(0.6, 6);                 // legacy: no age check
    const strict = run({ ...S, maxQuoteAgeSec: 24 * 3600 });           // lenient entry freshness, strict SALE freshness (60 s)
    expect(strict.wicklift.saleBid).toBeNull(); expect(strict.wicklift.outcome).toMatch(/^no_sale_possible/);
  });
  it("only a fraction of the contracts sell when depth is limited; the rest is held to settlement", () => {
    const m = mkt(85, [c(0, 0.2, 0.3), c(570, 0.6, 0.62), c(601, 0.6, 0.62)]);
    const run = (f: number) => { const pp = { ...P, saleFillFraction: f }; return runEpisode(prepareSol(slide, pp), [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 1499 * 60, T0, 5, pp)!; };
    const full = run(1), half = run(0.5);
    expect(half.wicklift.saleNet).toBeGreaterThan(0); expect(half.wicklift.saleNet).toBeLessThan(full.wicklift.saleNet * 0.6);
    expect(half.wicklift.newLiq!).toBeGreaterThan(full.wicklift.newLiq!); // less margin credited => liquidation price falls less
  });
  it("entry price is known AT the entry time: the close of the minute that ended then, not of the minute that follows", () => {
    const sol = path([[0, 100], [300, 100]], 300); sol[60] = { t: sol[60].t, low: 99, high: 120, close: 120 }; // the minute starting at entry jumps
    const m = mkt(85, [c(0, 0.2, 0.3)]);
    const run = (pp: typeof P) => runEpisode(prepareSol(sol, pp), [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 299 * 60, T0 + 60 * 60, 5, pp)!;
    expect(run(P).entryPrice).toBe(120);               // legacy: close of the minute AFTER the entry time
    expect(run({ ...P, strictAlignment: true }).entryPrice).toBe(100);
  });
  it("the independent expiry comparator exists even when no touch contract matches (coupled one does not)", () => {
    const m = mkt(60, [c(0, 0.1, 0.2)]); // strike below liquidation: touch contract cannot be matched
    const run = (mode: "coupled" | "independent") => { const pp = { ...P, expiryMode: mode }; return runEpisode(prepareSol(flat(300), pp), [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 299 * 60, T0, 5, pp)!; };
    expect(run("coupled").wicklift.outcome).toBe("no_match"); expect(run("coupled").expiry.contracts).toBe(0);
    expect(run("independent").expiry.contracts).toBeGreaterThan(0);
  });
  it("a liquidation residual below 1 lowers wealth only for liquidated arms", () => {
    const sol = path([[0, 100], [100, 70], [400, 70]], 400); const m = mkt(85, [c(0, 0.2, 0.3)]);
    const run = (r: number) => { const pp = { ...P, liqResidualFraction: r }; return runEpisode(prepareSol(sol, pp), [m], new Map([[m.ticker, new Book(m.candles)]]), "E", T0 + 399 * 60, T0, 5, pp)!; };
    expect(run(0).none.wealth).toBeLessThan(run(1).none.wealth);
  });
});
describe("model pricing", () => {
  it("digital price is monotone in spot and bounded", () => {
    const a = probBelow(100, 85, 0.0001, 86400 * 10), b = probBelow(90, 85, 0.0001, 86400 * 10), c2 = probBelow(80, 85, 0.0001, 86400 * 10);
    expect(a).toBeLessThan(b); expect(b).toBeLessThan(c2); expect(a).toBeGreaterThanOrEqual(0); expect(c2).toBeLessThanOrEqual(1);
    expect(probBelow(80, 85, 0.0001, 0)).toBe(1); expect(probBelow(90, 85, 0.0001, 0)).toBe(0);
  });
});
describe("Book (sparse Kalshi candles)", () => {
  it("forward-fills bid and ask independently and treats null as no observation", () => {
    const b = new Book([c(10, 0.5, 0.6), { ...c(20, 0.5, 0.6), bidClose: -1, askClose: -1, bidLow: -1, askHigh: -1 }, c(30, 0.7, 0.8)]);
    expect(b.bidClose(T0 + 25 * 60)!.v).toBe(5000); expect(b.bidClose(T0 + 25 * 60)!.ageSec).toBe(15 * 60);
    expect(b.bidClose(T0 + 5 * 60)).toBeNull(); expect(b.askAt(T0 + 5 * 60)).toBe(-1);
  });
  it("sale bid is the worse of last state and the lowest bid in the containing minute (conservative)", () => {
    const b = new Book([c(10, 0.8, 0.9), c(11, 0.85, 0.9, 0.5)]);
    expect(b.bidAt(T0 + 10 * 60 + 20)).toBe(5000); // dips to 0.50 inside the minute containing the sale
  });
});
describe("reproducibility on the committed data", () => {
  const have = existsSync("data/sol/coinbase-SOL-USD-1m.csv.gz") && existsSync("public/replay.json");
  it.runIf(have)("npm run replay regenerates a byte-identical public/replay.json", () => {
    const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
    const before = sha("public/replay.json");
    execFileSync("npx", ["tsx", "scripts/replay.ts"], { stdio: "pipe" });
    expect(sha("public/replay.json")).toBe(before);
  }, 120_000);
  it.runIf(have)("every featured case and the summaries come from the episode table", () => {
    const r = JSON.parse(readFileSync("public/replay.json", "utf8"));
    for (const f of r.featured) if (f.episode) expect(r.episodes.some((e: any) => e.id === f.episode.id)).toBe(true);
    for (const L of [3, 5, 10]) expect(r.summary[`${L}x`].episodes).toBe(r.episodes.filter((e: any) => e.lev === L).length);
  });
});
