import { NextResponse } from "next/server";
import { orderProceeds } from "@/lib/proceeds-server";
import { ipOf, isPubkey, limit } from "@/lib/server";
export const dynamic = "force-dynamic";
/** Read-only: USDC/JupUSD that confirmed transactions touching ONE sale order delivered to ONE wallet. Never a balance difference. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 30)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const u = new URL(req.url), owner = u.searchParams.get("owner"), order = u.searchParams.get("order");
  if (!isPubkey(owner) || !isPubkey(order)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try { return NextResponse.json(await orderProceeds(owner!, order!), { headers: { "cache-control": "no-store" } }); }
  catch { return NextResponse.json({ error: "rpc_unavailable" }, { status: 503 }); }
}
