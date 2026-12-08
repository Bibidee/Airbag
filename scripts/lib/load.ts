/** Shared loader for the replay inputs under data/ (deterministic; no network, clock or randomness). */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { Book, Candle, DEFAULTS, Episode, KMarket, Minute, Params, prepareSol, runEpisode, Prepared } from "../../lib/replay-engine";

export const ts = (s: string) => Math.floor(Date.parse(s) / 1000);
export const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/* ---- load inputs ---- */
const solGz = readFileSync("data/sol/coinbase-SOL-USD-1m.csv.gz");
export const minutesRaw: Minute[] = gunzipSync(solGz).toString().split("\n").slice(1).filter(Boolean).map((l) => {
  const [t, low, high, , close] = l.split(","); return { t: +t, low: +low, high: +high, close: +close };
});
const mj = readFileSync("data/kalshi/markets.json");
export const meta = JSON.parse(mj.toString());
export const inputHashes: Record<string, string> = { "data/sol/coinbase-SOL-USD-1m.csv.gz": sha(solGz), "data/kalshi/markets.json": sha(mj) };
export const markets: KMarket[] = [];
for (const m of meta.markets) {
  const f = `data/kalshi/candles-${m.ticker}.json.gz`; let buf: Buffer;
  try { buf = readFileSync(f); } catch { continue; }
  inputHashes[f] = sha(buf);
  const d = JSON.parse(gunzipSync(buf).toString());
  const candles: Candle[] = d.rows.map((r: number[]) => ({ endTs: r[0], bidOpen: r[1], bidLow: r[2], bidClose: r[3], askClose: r[4], askHigh: r[5] }));
  candles.sort((a, b) => a.endTs - b.endTs);
  markets.push({ ticker: m.ticker, event: m.event, strike: m.strike, open: ts(m.open), close: ts(m.close), settlementTs: m.settlementTs ? ts(m.settlementTs) : null, result: m.result, candles });
}
export const books = new Map(markets.map((m) => [m.ticker, new Book(m.candles)]));
export const prep: Prepared = prepareSol(minutesRaw, DEFAULTS);
export const dataEnd = prep.minutes[prep.minutes.length - 1].t;

export const eventMeta = new Map<string, { horizon: number }>();
for (const m of meta.markets) eventMeta.set(m.event, { horizon: ts(m.expectedExpiration) });
export const events = [...new Set(markets.map((m) => m.event))].sort();
export const completeEvents = events.filter((e) => eventMeta.get(e)!.horizon <= dataEnd && markets.filter((m) => m.event === e).length >= 4);

/* ---- episodes ---- */
export const LEVS = [3, 5, 10];
export function runAll(p: Params, levs = LEVS): Episode[] {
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
