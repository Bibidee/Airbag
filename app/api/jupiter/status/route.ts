import { NextResponse } from "next/server";
import { listPositions, orderStatus, JupError } from "@/lib/jupiter";
import { ipOf, isPubkey, limit } from "@/lib/server";
export const dynamic = "force-dynamic";
/** Read-only: GET ?order=<orderPubkey> for an order's fill status, or ?owner=<pubkey> for the wallet's open positions. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 60)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const u = new URL(req.url); const order = u.searchParams.get("order"), owner = u.searchParams.get("owner");
  try {
    if (isPubkey(order)) return NextResponse.json({ order: await orderStatus(order!) }, { headers: { "cache-control": "no-store" } });
    if (isPubkey(owner)) return NextResponse.json({ positions: await listPositions(owner!) }, { headers: { "cache-control": "no-store" } });
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } catch (e) { const j = e as JupError; return NextResponse.json({ error: j.code ?? "failed", detail: j.message }, { status: 502 }); }
}
