import { NextResponse } from "next/server";
import { reconcileOrder } from "@/lib/proceeds-server";
import { ipOf, isPubkey, limit } from "@/lib/server";
export const dynamic = "force-dynamic";
import { bindingFrom } from "@/lib/binding";

/**
 * Read-only. body: { owner, order, convSigs[], depSigs[], knownLinked[] } (signatures from the client's ledger). Every amount in the answer is
 * re-derived from confirmed chain data; the ledger only says WHICH transactions to look at, so it cannot inflate anything.
 */
export async function POST(req: Request) {
  if (!limit(ipOf(req), 20)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let b: any; try { b = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  if (!isPubkey(b?.owner) || !isPubkey(b?.order)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try { return NextResponse.json(await (() => { const x = bindingFrom(b); return reconcileOrder(b.owner, b.order, x.convSigs, x.depSigs, x.knownLinked); })(), { headers: { "cache-control": "no-store" } }); }
  catch { return NextResponse.json({ error: "rpc_unavailable" }, { status: 503 }); }
}
