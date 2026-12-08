// LEGACY / DISABLED PATH: Kalshi outcome tokens via DFlow. Kalshi restricted DFlow API access and the metadata host does not resolve (docs/history/kalshi-dflow-status.md).
// Kept for provenance and fixture tests; the live purchase route is Jupiter (app/api/jupiter/*). Nothing here is reachable for a real purchase while liveTradingEnabled is false.
import { NextResponse } from "next/server";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { DFLOW_TRADE, orderUrl, validateOrder } from "@/lib/dflow";
import { dflow, probeDflow, getOutcomeInfo } from "@/lib/dflow-server";
import { USDC_MINT } from "@/lib/phoenix";
import { guardBase64Transaction } from "@/lib/tx-guard";
export const dynamic = "force-dynamic";

const TICKER = /^KXSOLMINMON-SOL-[A-Z0-9-]{1,40}$/; // the only market family Wicklift V1 supports
/** DFlow program ids that may appear in a returned transaction. The owner sets these ONLY after verifying them from DFlow's own documentation. Empty => every provider transaction is rejected (fail closed). */
const providerPrograms = () => (process.env.DFLOW_PROGRAM_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Quote + unsigned transaction for buying (USDC -> YES outcome token) or selling (YES -> USDC) one verified Kalshi SOL market.
 * The client does NOT choose mints: they are derived server-side from DFlow's market metadata, which must settle in USDC.
 * The response is validated (mints, exact input amount) and the transaction is decoded and policy-checked before it is returned.
 * Refuses unless the provider probe verified live trading. NOTE: no client code currently signs or submits this transaction.
 */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 20)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "30" } });
  const u = new URL(req.url);
  const ticker = u.searchParams.get("ticker"), side = u.searchParams.get("side"), user = u.searchParams.get("userPublicKey"), amount = u.searchParams.get("amount");
  if (!ticker || !TICKER.test(ticker) || (side !== "buy" && side !== "sell") || !isPubkey(user) || !/^[1-9]\d{0,17}$/.test(amount ?? "")) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const st = await probeDflow();
  if (!st.liveTradingEnabled) return NextResponse.json({ error: "live_trading_disabled", reason: st.reason }, { status: 503 });
  try {
    const info = await getOutcomeInfo(ticker);
    if (!info.settlesInUsdc) return NextResponse.json({ error: "unsupported_settlement", detail: "Market does not settle in USDC; Wicklift V1 supports USDC only." }, { status: 422 });
    if (info.status !== "active" && info.status !== "open") return NextResponse.json({ error: "market_not_open", detail: info.status }, { status: 422 });
    const req2 = side === "buy" ? { inputMint: USDC_MINT, outputMint: info.yesMint, amount: BigInt(amount!), userPublicKey: user!, slippageBps: 100 } : { inputMint: info.yesMint, outputMint: USDC_MINT, amount: BigInt(amount!), userPublicKey: user!, slippageBps: 100 };
    const url = orderUrl(req2, DFLOW_TRADE);
    const r = await dflow.get(`order-${url}`, 0, () => fetch(url, { signal: AbortSignal.timeout(10_000) }), { priority: "high", maxStaleMs: 0 });
    const order = validateOrder(r.data, req2, { requireTransaction: true });
    guardBase64Transaction(order.transaction!, { user: user!, allowedMints: [USDC_MINT, info.yesMint], providerPrograms: providerPrograms() });
    return NextResponse.json(order, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const m = (e as Error).message;
    if (/^Transaction guard|^DFlow order rejected/.test(m)) return NextResponse.json({ error: "order_rejected", detail: m }, { status: 422 });
    return NextResponse.json({ error: "dflow_unavailable", detail: m }, { status: 502 });
  }
}
