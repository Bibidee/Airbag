/**
 * Jupiter Prediction API adapter (hedge route). https://api.jup.ag/prediction/v1
 *
 * IMPORTANT: this is a DIFFERENT instrument from Wicklift's reference market. Jupiter lists Polymarket-sourced
 * "What price will Solana hit in …?" dip markets that resolve YES if any Binance SOL/USDT 1-minute candle LOW is at or
 * below the strike. Kalshi KXSOLMINMON resolves on CF Benchmarks SOLUSD_RTI. Everything built on this module must
 * label the provider, the resolution source and the fee. Nothing here signs anything: it builds requests, validates
 * responses and decodes the unsigned transactions that the USER signs in their own wallet.
 *
 * Buys are rejected by Jupiter from US / South Korea / Australia IPs (unsupported_region), so the server is pinned to fra1.
 */
import { z } from "zod";
import { BookLevel, StrikeQuote } from "./wicklift";
import { parseUsdc } from "./money";
import { Upstream } from "./upstream";

export const JUP_BASE = process.env.JUPITER_API_BASE ?? "https://api.jup.ag/prediction/v1";
export const USDC_MINT_JUP = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const MIN_ORDER_USDC_MICRO = 5_000_000n; // Jupiter's documented minimum order: $5
export const KEYLESS_RPS = 0.5;
const hasKey = () => !!process.env.JUPITER_API_KEY;
export const jupiter = new Upstream("jupiter", { rps: hasKey() ? 5 : KEYLESS_RPS, maxConcurrent: 2 });
const headers = (): Record<string, string> => ({ accept: "application/json", ...(process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {}) });

/* ---------------------------------------------------------------- schemas */
const Pricing = z.object({ buyYesPriceUsd: z.number().nullable().optional(), sellYesPriceUsd: z.number().nullable().optional(), buyNoPriceUsd: z.number().nullable().optional(), sellNoPriceUsd: z.number().nullable().optional() }).partial().passthrough();
export const JMarket = z.object({
  marketId: z.string(), title: z.string(), status: z.string(), closeTime: z.number().nullable().optional(), pricing: Pricing.optional(),
  rulesPrimary: z.string().optional(), provider: z.string().optional(), eventId: z.string().optional(),
}).passthrough();
export const JEvent = z.object({ eventId: z.string(), isActive: z.boolean().optional(), metadata: z.object({ title: z.string().optional() }).passthrough().optional(), markets: z.array(JMarket).optional() }).passthrough();
export type JupMarket = z.infer<typeof JMarket>;

export interface DipMarket { marketId: string; eventId: string; eventTitle: string; strikeUsd: number; status: string; closeTime: number | null; buyYesMicro: bigint | null; sellYesMicro: bigint | null; resolutionSource: string }

const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? BigInt(Math.round(n)) : null);

/** Dip markets are titled "↓ 50" (touch at or below $50). Up markets ("↑ 140") are ignored. */
export function parseDipStrike(title: string): number | null {
  const m = /^\s*↓\s*\$?(\d+(?:\.\d+)?)\s*$/.exec(title); if (!m) return null; const v = Number(m[1]); return v > 0 && v < 100_000 ? v : null;
}
/** Only events whose title says Solana "hit" price are eligible; everything else is rejected by name. */
export const isSolHitEvent = (title: string | undefined) => !!title && /^what price will solana hit\b/i.test(title.trim());

export function dipMarketsFromEvent(ev: z.infer<typeof JEvent>): DipMarket[] {
  const title = ev.metadata?.title ?? ""; if (!isSolHitEvent(title)) return [];
  const out: DipMarket[] = [];
  for (const m of ev.markets ?? []) {
    const strike = parseDipStrike(m.title); if (strike === null) continue;
    const src = /Binance[^.]*SOL\/USDT[^.]*"Low"|Binance 1 minute candle/i.test(m.rulesPrimary ?? "") ? "Binance SOL/USDT 1-minute candle low" : "see market rules";
    out.push({ marketId: m.marketId, eventId: ev.eventId, eventTitle: title, strikeUsd: strike, status: m.status, closeTime: m.closeTime ?? null, buyYesMicro: num(m.pricing?.buyYesPriceUsd), sellYesMicro: num(m.pricing?.sellYesPriceUsd), resolutionSource: src });
  }
  return out;
}

/** Orderbook → YES bids (best first) and YES asks (best first; ask = 1 − NO bid), same convention as the Kalshi adapter. */
const Book = z.object({ yes_dollars: z.array(z.tuple([z.string(), z.number()])).default([]), no_dollars: z.array(z.tuple([z.string(), z.number()])).default([]) }).passthrough();
export function parseJupBook(raw: unknown): { yesBid: BookLevel[]; yesAsk: BookLevel[] } {
  const b = Book.parse(raw);
  const lv = (p: string, q: number) => ({ price: parseUsdc(p), qty: BigInt(Math.floor(q)) });
  const bids: BookLevel[] = b.yes_dollars.map(([p, q]) => lv(p, q)).filter((l) => l.qty > 0n && l.price > 0n).map((l) => ({ priceMicro: l.price, qty: l.qty })).sort((a, c) => (a.priceMicro < c.priceMicro ? 1 : -1));
  const asks: BookLevel[] = b.no_dollars.map(([p, q]) => lv(p, q)).filter((l) => l.qty > 0n && l.price < 1_000_000n && l.price > 0n).map((l) => ({ priceMicro: 1_000_000n - l.price, qty: l.qty })).sort((a, c) => (a.priceMicro > c.priceMicro ? 1 : -1));
  return { yesBid: bids, yesAsk: asks };
}

export function toStrikeQuote(m: DipMarket, book: { yesBid: BookLevel[]; yesAsk: BookLevel[] }, quotedAtMs: number): StrikeQuote {
  const open = m.status === "open" && (m.closeTime === null || m.closeTime * 1000 > quotedAtMs);
  // executable stays null: a book is not a verified fill, and buys depend on region and key. Never assumed true.
  return { ticker: `JUP:${m.marketId}`, strikeUsd: m.strikeUsd, status: open ? "open" : "closed", yesBid: book.yesBid, yesAsk: book.yesAsk, quotedAtMs, executable: null };
}

/* ---------------------------------------------------------------- network (read) */
const getJson = async (path: string, ttlMs: number, priority: "high" | "low" = "low") =>
  (await jupiter.get<any>(`j:${path}`, ttlMs, () => fetch(`${JUP_BASE}${path}`, { headers: headers() }), { priority, parse: (r) => r.json() }));

/** Discover the open SOL dip markets (cached 60 s; one search + one call per event). */
export async function listSolDipMarkets(): Promise<{ markets: DipMarket[]; ageMs: number; stale: boolean }> {
  const s = await getJson(`/events/search?query=${encodeURIComponent("What price will Solana hit")}&limit=20`, 60_000);
  const events = (s.data?.data ?? []) as any[]; const markets: DipMarket[] = []; let age = s.ageMs, stale = s.stale;
  for (const e of events) {
    if (!isSolHitEvent(e?.metadata?.title) || e?.isActive === false) continue;
    const r = await getJson(`/events/${encodeURIComponent(e.eventId)}?includeMarkets=true`, 60_000);
    age = Math.max(age, r.ageMs); stale = stale || r.stale;
    markets.push(...dipMarketsFromEvent(JEvent.parse(r.data?.data ?? r.data)));
  }
  return { markets: markets.filter((m) => m.status === "open").sort((a, b) => a.strikeUsd - b.strikeUsd), ageMs: age, stale };
}
export async function getMarketFresh(marketId: string): Promise<JupMarket> { const r = await getJson(`/markets/${encodeURIComponent(marketId)}`, 3_000, "high"); return JMarket.parse(r.data?.data ?? r.data); }
export async function getBook(marketId: string, priority: "high" | "low" = "low") { const r = await getJson(`/orderbook/${encodeURIComponent(marketId)}`, 8_000, priority); return { ...parseJupBook(r.data), ageMs: r.ageMs, stale: r.stale }; }
export async function tradingActive(): Promise<boolean | null> { try { const r = await getJson("/trading-status", 15_000); return typeof r.data?.trading_active === "boolean" ? r.data.trading_active : null; } catch { return null; } }

/* ---------------------------------------------------------------- network (build; never signs) */
export class JupError extends Error { constructor(msg: string, public code?: string, public status?: number) { super(msg); } }
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${JUP_BASE}${path}`, { method, headers: { ...headers(), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new JupError(j?.message ?? `Jupiter HTTP ${r.status}`, j?.code, r.status);
  return j;
};

export const BuiltOrder = z.object({ transaction: z.string().min(40), requiredSigners: z.array(z.string()).optional(), execution: z.unknown().optional(), externalOrderId: z.string().optional(), order: z.unknown().optional(), txMeta: z.unknown().optional() }).passthrough();
export type BuiltOrderT = z.infer<typeof BuiltOrder>;

export interface BuyRequest { owner: string; marketId: string; usdcMicro: bigint }
/** Validate a buy BEFORE calling Jupiter: allow-listed market (an open SOL dip market), YES side, USDC only, ≥ $5, ≤ cap. */
export function validateBuy(req: BuyRequest, allowed: DipMarket[], capMicro: bigint): DipMarket {
  const m = allowed.find((x) => x.marketId === req.marketId);
  if (!m) throw new JupError("Market is not an open Solana dip market from the allow-list.", "market_not_allowed", 422);
  if (m.status !== "open") throw new JupError("Market is not open.", "market_not_open", 422);
  if (req.usdcMicro < MIN_ORDER_USDC_MICRO) throw new JupError("Jupiter's minimum order is $5.", "below_minimum", 422);
  if (req.usdcMicro > capMicro) throw new JupError("Amount exceeds the per-order cap.", "above_cap", 422);
  return m;
}
export async function buildBuy(req: BuyRequest): Promise<BuiltOrderT> {
  return BuiltOrder.parse(await call("POST", "/orders", { ownerPubkey: req.owner, marketId: req.marketId, isYes: true, isBuy: true, depositAmount: req.usdcMicro.toString(), depositMint: USDC_MINT_JUP }));
}
export async function getPosition(pubkey: string): Promise<any> { return call("GET", `/positions/${encodeURIComponent(pubkey)}`); }
export async function buildSell(positionPubkey: string, owner: string): Promise<BuiltOrderT> {
  return BuiltOrder.parse(await call("DELETE", `/positions/${encodeURIComponent(positionPubkey)}`, { ownerPubkey: owner }));
}
export async function submitSigned(signedTransaction: string, context: unknown, requestId?: string): Promise<any> {
  return call("POST", "/execute", { signedTransaction, context, ...(requestId ? { requestId } : {}) });
}
export async function orderStatus(orderPubkey: string): Promise<any> { return call("GET", `/orders/status/${encodeURIComponent(orderPubkey)}`); }
export async function listPositions(owner: string): Promise<any> { return call("GET", `/positions?ownerPubkey=${encodeURIComponent(owner)}`); }
