import { NextResponse } from "next/server";
import { getBook, listSolDipMarkets, toStrikeQuote, tradingActive, JUP_BASE } from "@/lib/jupiter";
import { ipOf, limit } from "@/lib/server";
export const dynamic = "force-dynamic";

const ser = (q: any) => ({ ...q, yesBid: q.yesBid.map((l: any) => ({ p: l.priceMicro.toString(), q: l.qty.toString() })), yesAsk: q.yesAsk.map((l: any) => ({ p: l.priceMicro.toString(), q: l.qty.toString() })) });

/**
 * Read-only: open Solana DIP markets from Jupiter (Polymarket-sourced; resolves on Binance SOL/USDT 1-minute lows).
 * Order books are fetched only for strikes inside the window that matters for the caller's liquidation price (?liq=&mark=),
 * so the keyless 0.5 req/s budget is not burned on irrelevant markets.
 */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 30)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "20" } });
  const u = new URL(req.url); const mark = Number(u.searchParams.get("mark"));
  // ?liq= one liquidation price, or ?liqs=a,b,c: every liquidation price a strategy could reach (e.g. after extra margin). For each, and each expiry,
  // the nearest eligible strike (>= liq*1.03, < mark*0.99) gets its order book, so contracts that only become eligible after margin is added are priced too.
  const liqs = [...new Set((u.searchParams.get("liqs") ?? u.searchParams.get("liq") ?? "").split(",").map(Number).filter((x) => Number.isFinite(x) && x > 0).map((x) => Math.round(x * 100) / 100))].slice(0, 8);
  const windowed = liqs.length > 0 && Number.isFinite(mark) && mark > 0;
  try {
    const [{ markets, ageMs, stale }, active] = await Promise.all([listSolDipMarkets(), tradingActive()]);
    const out: any[] = []; const now = Date.now();
    const want = new Set<string>(); const MAX_BOOKS = 14;
    if (windowed) for (const l of liqs) {
      const byExp = new Map<number | null, any>();
      for (const m of markets) { if (m.strikeUsd < l * 1.03 || m.strikeUsd >= mark * 0.99) continue; const cur = byExp.get(m.closeTime); if (!cur || m.strikeUsd < cur.strikeUsd) byExp.set(m.closeTime, m); }
      for (const m of byExp.values()) if (want.size < MAX_BOOKS) want.add(m.marketId);
    }
    for (const m of markets) {
      const inWin = want.has(m.marketId);
      if (!inWin) { out.push({ marketId: m.marketId, eventId: m.eventId, eventTitle: m.eventTitle, strikeUsd: m.strikeUsd, buyYes: m.buyYesMicro?.toString() ?? null, sellYes: m.sellYesMicro?.toString() ?? null, closeTime: m.closeTime, bookFetched: false }); continue; }
      try { const b = await getBook(m.marketId); out.push({ marketId: m.marketId, eventId: m.eventId, eventTitle: m.eventTitle, strikeUsd: m.strikeUsd, bookFetched: true, quote: ser(toStrikeQuote(m, b, now - b.ageMs)), ageMs: b.ageMs, stale: b.stale, closeTime: m.closeTime, resolutionSource: m.resolutionSource }); }
      catch (e) { out.push({ marketId: m.marketId, strikeUsd: m.strikeUsd, error: (e as Error).message }); }
    }
    return NextResponse.json({ provider: "jupiter", underlying: "Polymarket", instrument: "dip-to-strike touch market resolving on Binance SOL/USDT 1-minute candle low (NOT Kalshi's index)", feeNote: "Jupiter charges a fee on executed buys and sells; the exact amount is returned when an order is built.", base: JUP_BASE, tradingActive: active, listAgeMs: ageMs, listStale: stale, markets: out, serverTime: now }, { headers: { "cache-control": "public, s-maxage=8, stale-while-revalidate=20" } });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 503 }); }
}
