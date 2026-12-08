/**
 * Read-only Kalshi market data (public API) for the KXSOLMINMON series ("How low will SOL get"), including real
 * order-book depth. This is the REFERENCE market: prices here are Kalshi's. Whether the same outcome token can be
 * bought/sold (legacy DFlow route, or the Jupiter route for a different contract) is tracked separately (StrikeQuote.executable). Never used to place orders.
 */
import { z } from "zod";
import { BookLevel, StrikeQuote } from "./wicklift";
import { Micro, parseUsdc } from "./money";
import { Upstream } from "./upstream";

export const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
export const SERIES = "KXSOLMINMON";

const Market = z.object({
  ticker: z.string(), event_ticker: z.string(), status: z.string(), cap_strike: z.number().optional(), floor_strike: z.number().optional(),
  close_time: z.string(), expected_expiration_time: z.string().optional(), yes_bid_dollars: z.string().optional(), yes_ask_dollars: z.string().optional(),
  volume_fp: z.string().optional(), open_interest_fp: z.string().optional(), result: z.string().optional(),
  rules_primary: z.string().optional(), rules_secondary: z.string().optional(), yes_sub_title: z.string().optional(),
}).passthrough();
const Markets = z.object({ markets: z.array(Market) });
const Book = z.object({ orderbook_fp: z.object({ yes_dollars: z.array(z.tuple([z.string(), z.string()])).default([]), no_dollars: z.array(z.tuple([z.string(), z.string()])).default([]) }) });

export type KalshiMarket = z.infer<typeof Market>;

export const kalshi = new Upstream("kalshi", { rps: 3, maxConcurrent: 2 });

export async function listOpenMarkets(): Promise<{ markets: KalshiMarket[]; ageMs: number; stale: boolean }> {
  const r = await kalshi.get("markets-open", 5 * 60_000, () => fetch(`${KALSHI}/markets?series_ticker=${SERIES}&status=open&limit=100`, { headers: { accept: "application/json" } }),
    { priority: "low", parse: async (res) => Markets.parse(await res.json()).markets });
  return { markets: r.data, ageMs: r.ageMs, stale: r.stale };
}

/** Parse Kalshi's two-sided book into YES bids (best first) and YES asks (best first; ask = 1 − best NO bid). */
export function parseBook(raw: unknown): { yesBid: BookLevel[]; yesAsk: BookLevel[] } {
  const b = Book.parse(raw).orderbook_fp;
  const qty = (s: string) => BigInt(Math.floor(parseFloat(s)));
  const bids: BookLevel[] = b.yes_dollars.map(([p, q]) => ({ priceMicro: parseUsdc(p), qty: qty(q) })).filter((l) => l.qty > 0n).sort((a, c) => (a.priceMicro < c.priceMicro ? 1 : -1));
  const asks: BookLevel[] = b.no_dollars.map(([p, q]) => ({ priceMicro: 1_000_000n - parseUsdc(p), qty: qty(q) })).filter((l) => l.qty > 0n && l.priceMicro < 1_000_000n && l.priceMicro > 0n).sort((a, c) => (a.priceMicro < c.priceMicro ? -1 : 1));
  return { yesBid: bids, yesAsk: asks };
}

export async function getQuote(m: KalshiMarket, executable: boolean | null, priority: "high" | "low" = "low", ttlMs = 10_000): Promise<{ quote: StrikeQuote; ageMs: number; stale: boolean }> {
  const r = await kalshi.get(`book-${m.ticker}`, ttlMs, () => fetch(`${KALSHI}/markets/${m.ticker}/orderbook`, { headers: { accept: "application/json" } }), { priority, parse: async (res) => parseBook(await res.json()) });
  const strike = m.cap_strike ?? m.floor_strike ?? NaN;
  const quotedAtMs = Date.now() - r.ageMs;
  const status = m.status === "active" || m.status === "open" ? "open" : m.status === "closed" ? "closed" : m.status === "settled" || m.status === "finalized" ? "settled" : "unknown";
  return { quote: { ticker: m.ticker, strikeUsd: strike, status, yesBid: r.data.yesBid, yesAsk: r.data.yesAsk, quotedAtMs, executable }, ageMs: r.ageMs, stale: r.stale };
}

export const dollars = (m: Micro) => Number(m) / 1e6;
