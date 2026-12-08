import { NextResponse } from "next/server";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { DFLOW_TRADE, orderUrl } from "@/lib/dflow";
import { dflow, probeDflow } from "@/lib/dflow-server";
export const dynamic = "force-dynamic";

/** Quote + unsigned transaction via DFlow, through the shared rate-limited upstream. Refuses unless the probe verified live trading. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 20)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "30" } });
  const u = new URL(req.url);
  const inputMint = u.searchParams.get("inputMint"), outputMint = u.searchParams.get("outputMint"), user = u.searchParams.get("userPublicKey");
  const amount = u.searchParams.get("amount");
  if (!isPubkey(inputMint) || !isPubkey(outputMint) || !/^\d{1,18}$/.test(amount ?? "") || (user && !isPubkey(user))) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const st = await probeDflow();
  if (!st.liveTradingEnabled) return NextResponse.json({ error: "live_trading_disabled", reason: st.reason }, { status: 503 });
  try {
    const url = orderUrl({ inputMint, outputMint, amount: BigInt(amount!), userPublicKey: user ?? undefined, slippageBps: 100 }, DFLOW_TRADE);
    const r = await dflow.get(`order-${url}`, 0, () => fetch(url, { signal: AbortSignal.timeout(10_000) }), { priority: "high", maxStaleMs: 0 });
    return NextResponse.json(r.data, { headers: { "cache-control": "no-store" } });
  } catch (e) { return NextResponse.json({ error: "dflow_unavailable", detail: (e as Error).message }, { status: 502 }); }
}
