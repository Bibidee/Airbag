import { NextResponse } from "next/server";
import { getQuote, listOpenMarkets } from "@/lib/kalshi";
import { probeDflow } from "@/lib/dflow-server";
export const dynamic = "force-dynamic";

const ser = (q: any) => ({ ...q, yesBid: q.yesBid.map((l: any) => ({ p: l.priceMicro.toString(), q: l.qty.toString() })), yesAsk: q.yesAsk.map((l: any) => ({ p: l.priceMicro.toString(), q: l.qty.toString() })) });

export async function GET() {
  try {
    const [{ markets, ageMs: listAge, stale: listStale }, dflow] = await Promise.all([listOpenMarkets(), probeDflow()]);
    // Executability: true only if DFlow verified route + metadata. Otherwise null (unverified) — never assumed true.
    const executable = dflow.liveTradingEnabled ? true : null;
    const sol = markets.filter((m) => m.status === "active" || m.status === "open").sort((a, b) => (a.cap_strike ?? 0) - (b.cap_strike ?? 0));
    const quotes: any[] = [];
    for (const m of sol) {
      try { const { quote, ageMs, stale } = await getQuote(m, executable, "low"); quotes.push({ ...ser(quote), ageMs, stale, close: m.close_time, volume: m.volume_fp ?? null, openInterest: m.open_interest_fp ?? null, rule: m.rules_secondary ?? null, title: m.yes_sub_title ?? null }); }
      catch (e) { quotes.push({ ticker: m.ticker, strikeUsd: m.cap_strike, error: (e as Error).message }); }
    }
    return NextResponse.json({ quotes, listAgeMs: listAge, listStale, dflow, serverTime: Date.now() }, { headers: { "cache-control": "public, s-maxage=8, stale-while-revalidate=20" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
}
