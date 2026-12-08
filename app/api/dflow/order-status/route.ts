// LEGACY / DISABLED PATH: Kalshi outcome tokens via DFlow. Kalshi restricted DFlow API access and the metadata host does not resolve (docs/history/kalshi-dflow-status.md).
// Kept for provenance and fixture tests; the live purchase route is Jupiter (app/api/jupiter/*). Nothing here is reachable for a real purchase while liveTradingEnabled is false.
import { NextResponse } from "next/server";
import { ipOf, limit } from "@/lib/server";
import { DFLOW_TRADE } from "@/lib/dflow";
import { dflow } from "@/lib/dflow-server";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!limit(ipOf(req), 60)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "10" } });
  const sig = new URL(req.url).searchParams.get("signature");
  if (!sig || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    // 2s cache coalesces concurrent pollers on one instance; financial status polls are high priority.
    const r = await dflow.get(`status-${sig}`, 1500, () => fetch(`${DFLOW_TRADE}/order-status?signature=${sig}`, { signal: AbortSignal.timeout(8000) }), { priority: "high", maxStaleMs: 10_000 });
    return NextResponse.json({ ...(r.data as object), _stale: r.stale }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return NextResponse.json({ error: "dflow_unavailable", detail: (e as Error).message }, { status: 502 }); }
}
