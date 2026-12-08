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
  const u = new URL(req.url); const liq = Number(u.searchParams.get("liq")), mark = Number(u.searchParams.get("mark"));
  const windowed = Number.isFinite(liq) && liq > 0 && Number.isFinite(mark) && mark > liq;
  try {
    const [{ markets, ageMs, stale }, active] = await Promise.all([listSolDipMarkets(), tradingActive()]);
    const out: any[] = []; const now = Date.now();
    for (const m of markets) {
      const inWin = windowed && m.strikeUsd >= liq * 1.03 && m.strikeUsd < mark;
      if (!inWin) { out.push({ marketId: m.marketId, eventId: m.eventId, eventTitle: m.eventTitle, strikeUsd: m.strikeUsd, buyYes: m.buyYesMicro?.toString() ?? null, sellYes: m.sellYesMicro?.toString() ?? null, closeTime: m.closeTime, bookFetched: false }); continue; }
      try { const b = await getBook(m.marketId); out.push({ marketId: m.marketId, eventId: m.eventId, eventTitle: m.eventTitle, strikeUsd: m.strikeUsd, bookFetched: true, quote: ser(toStrikeQuote(m, b, now - b.ageMs)), ageMs: b.ageMs, stale: b.stale, closeTime: m.closeTime, resolutionSource: m.resolutionSource }); }
      catch (e) { out.push({ marketId: m.marketId, strikeUsd: m.strikeUsd, error: (e as Error).message }); }
    }
    return NextResponse.json({ provider: "jupiter", underlying: "Polymarket", instrument: "dip-to-strike touch market resolving on Binance SOL/USDT 1-minute candle low (NOT Kalshi's index)", feeNote: "Jupiter charges a fee on executed buys and sells; the exact amount is returned when an order is built.", base: JUP_BASE, tradingActive: active, listAgeMs: ageMs, listStale: stale, markets: out, serverTime: now }, { headers: { "cache-control": "public, s-maxage=8, stale-while-revalidate=20" } });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 503 }); }
}
