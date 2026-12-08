/**
 * Downloads the fixed inputs for the Wick Replay and stores them under data/ (committed, so `npm run replay`
 * is reproducible offline). Resumable: existing files are skipped. Re-run with FORCE=1 to refresh.
 *  - Kalshi KXSOLMINMON ("How low will SOL get", monthly) markets: metadata for every 2026 event.
 *  - Kalshi per-market 1-minute yes bid/ask candles (sparse: a candle exists only when the book/trades changed).
 *  - Coinbase Exchange SOL-USD 1-minute candles (public). NOTE: Kalshi settles on CF Benchmarks SOLUSD_RTI,
 *    not Coinbase; Coinbase is a documented proxy.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { getJson } from "./lib/http";

const K = "https://api.elections.kalshi.com/trade-api/v2";
const FORCE = !!process.env.FORCE;
mkdirSync("data/kalshi", { recursive: true });
mkdirSync("data/sol", { recursive: true });

const ts = (s: string) => Math.floor(Date.parse(s) / 1000);

async function marketList() {
  const out = new Map<string, any>();
  for (const base of ["markets?status=settled", "markets?status=open", "markets?status=closed", "historical/markets?"]) {
    let cursor = "";
    do {
      const d: any = await getJson(`${K}/${base}&series_ticker=KXSOLMINMON&limit=1000${cursor ? "&cursor=" + cursor : ""}`.replace("?&", "?"));
      for (const m of d.markets) out.set(m.ticker, m);
      cursor = d.cursor;
    } while (cursor);
  }
  return [...out.values()];
}

const trim = (m: any) => ({
  ticker: m.ticker, event: m.event_ticker, strike: m.cap_strike, open: m.open_time, close: m.close_time,
  expectedExpiration: m.expected_expiration_time, settlementTs: m.settlement_ts ?? null, status: m.status, result: m.result,
  expirationValue: m.expiration_value ?? null, canCloseEarly: !!m.can_close_early, feeType: undefined,
  volume: m.volume_fp ?? null, openInterest: m.open_interest_fp ?? null,
});

async function candles(m: any, historical: boolean) {
  const file = `data/kalshi/candles-${m.ticker}.json.gz`;
  if (existsSync(file) && !FORCE) return;
  const start = ts(m.open_time), end = Math.min(ts(m.close_time) + 3600, Math.floor(Date.now() / 1000));
  const rows: number[][] = [];
  const step = 4900 * 60; // keep under 5000 one-minute candles per request
  for (let a = start; a < end; a += step) {
    const b = Math.min(a + step, end);
    const path = historical ? `historical/markets/${m.ticker}` : `series/KXSOLMINMON/markets/${m.ticker}`;
    const d: any = await getJson(`${K}/${path}/candlesticks?start_ts=${a}&end_ts=${b}&period_interval=1`, { minGapMs: 220 });
    for (const c of d.candlesticks ?? []) {
      // Two schemas: historical uses {open,low,high,close}, live uses {open_dollars,...}. Both are strings in dollars.
      const n = (x: any) => (x == null ? -1 : Math.round(parseFloat(x) * 10000)); // 1e-4 dollars
      const f = (o: any, k: string) => (o ? o[k] ?? o[k + "_dollars"] : null);
      rows.push([c.end_period_ts, n(f(c.yes_bid, "open")), n(f(c.yes_bid, "low")), n(f(c.yes_bid, "close")), n(f(c.yes_ask, "close")), n(f(c.yes_ask, "high")), Math.round(parseFloat(c.volume ?? c.volume_fp ?? "0") * 100)]);
    }
  }
  writeFileSync(file, gzipSync(JSON.stringify({ ticker: m.ticker, cols: ["end_ts", "bid_open", "bid_low", "bid_close", "ask_close", "ask_high", "volume_x100"], unit: "1e-4 USD per contract; -1 = null", rows })));
  console.log("candles", m.ticker, rows.length);
}

async function sol() {
  const file = "data/sol/coinbase-SOL-USD-1m.csv.gz";
  if (existsSync(file) && !FORCE) return console.log("sol exists");
  const from = ts("2026-02-25T00:00:00Z"), to = Math.floor(Date.now() / 1000) - 120;
  const map = new Map<number, string>();
  for (let a = from; a < to; a += 300 * 60) {
    const b = Math.min(a + 300 * 60, to);
    const d: any = await getJson(`https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60&start=${new Date(a * 1000).toISOString()}&end=${new Date(b * 1000).toISOString()}`, { minGapMs: 140 });
    for (const [t, low, high, open, close, vol] of d) map.set(t, `${t},${low},${high},${open},${close},${vol}`);
    if ((a - from) % (86400 * 10) < 300 * 60) console.log("sol", new Date(a * 1000).toISOString().slice(0, 10), map.size);
  }
  const lines = ["time,low,high,open,close,volume", ...[...map.entries()].sort((x, y) => x[0] - y[0]).map(([, v]) => v)];
  writeFileSync(file, gzipSync(lines.join("\n")));
  console.log("sol rows", map.size);
}

const all = (await marketList()).filter((m) => ts(m.open_time) >= ts("2026-02-20T00:00:00Z"));
all.sort((a, b) => a.ticker.localeCompare(b.ticker));
const histCutoff = ts("2026-10-08T00:00:00Z");
writeFileSync("data/kalshi/markets.json", JSON.stringify({ fetchedAt: new Date().toISOString(), source: K, markets: all.map(trim) }, null, 1));
console.log("markets", all.length);
await sol();
for (const m of all) {
  const settled = m.settlement_ts ? ts(m.settlement_ts) : Infinity;
  await candles(m, settled < histCutoff).catch(async (e) => { console.log("retry other endpoint", m.ticker, e.message.slice(0, 60)); await candles(m, settled >= histCutoff); });
}
console.log("done");
