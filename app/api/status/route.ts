import { NextResponse } from "next/server";
import { probeDflow } from "@/lib/dflow-server";
import { heliusUrl } from "@/lib/server";
import { kalshi, listOpenMarkets } from "@/lib/kalshi";
export const dynamic = "force-dynamic";

async function timed<T>(f: () => Promise<T>): Promise<{ ok: boolean; ms: number; detail: string; value?: T }> {
  const t = Date.now(); try { const v = await f(); return { ok: true, ms: Date.now() - t, detail: "ok", value: v }; } catch (e) { return { ok: false, ms: Date.now() - t, detail: (e as Error).message }; }
}
export async function GET() {
  const rpc = heliusUrl();
  const [helius, phoenix, dflow, kal] = await Promise.all([
    rpc ? timed(async () => { const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }), signal: AbortSignal.timeout(8000) }); const j = await r.json(); if (typeof j.result !== "number") throw new Error("bad response"); return j.result as number; }) : Promise.resolve({ ok: false, ms: 0, detail: "HELIUS_API_KEY not configured" }),
    timed(async () => { const r = await fetch("https://perp-api.phoenix.trade/v1/market/SOL/mark-price", { signal: AbortSignal.timeout(8000) }); const j = await r.json(); return j.markPrice.price as number; }),
    probeDflow(),
    timed(async () => (await listOpenMarkets()).markets.length),
  ]);
  return NextResponse.json({
    helius: { ok: helius.ok, ms: helius.ms, detail: helius.ok ? `slot ${(helius as any).value}` : helius.detail },
    phoenix: { ok: phoenix.ok, ms: phoenix.ms, detail: phoenix.ok ? `SOL mark $${(phoenix as any).value}` : phoenix.detail },
    dflow, kalshi: { ok: kal.ok, ms: kal.ms, detail: kal.ok ? `${(kal as any).value} open strikes` : kal.detail, limiter: kalshi.stats },
    checkedAt: Date.now(),
  }, { headers: { "cache-control": "public, s-maxage=20, stale-while-revalidate=40" } });
}
