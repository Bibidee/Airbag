import { NextResponse } from "next/server";
import { submitSigned, JupError } from "@/lib/jupiter";
import { decodeUnsignedTxResolved, guardTransaction } from "@/lib/tx-guard";
import { fetchLookupTable } from "@/lib/lookup";
import { jupPolicy } from "@/lib/jupiter-guard";
import { ipOf, limit } from "@/lib/server";
import { TicketError, verifyTicket } from "@/lib/ticket";
export const dynamic = "force-dynamic";

/** Forwards a transaction the USER signed in their own wallet to Jupiter. Re-checks program allow-list first. Never retries. */
export async function POST(req: Request) {
  if (!limit(ipOf(req), 10)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let b: any; try { b = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  const s = b?.signedTransaction; if (typeof s !== "string" || s.length < 100 || s.length > 4000 || !/^[A-Za-z0-9+/=]+$/.test(s) || typeof b?.context !== "object" || b.context === null || typeof b?.ticket !== "string") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const d = await decodeUnsignedTxResolved(s, fetchLookupTable);
    guardTransaction(d, jupPolicy(d.feePayer));
    const t = verifyTicket(b.ticket, d); // exact operation, fresh quote, single use
    const r = await submitSigned(s, b.context, t.id);
    return NextResponse.json({ result: r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof TicketError) return NextResponse.json({ error: e.code, detail: e.message, uncertain: false }, { status: e.code === "duplicate" ? 409 : e.code === "expired" ? 410 : 422 });
    const j = e as JupError; return NextResponse.json({ error: j.code ?? "failed", detail: j.message, uncertain: !j.status }, { status: j.status && j.status >= 400 && j.status < 500 ? j.status : 502 }); }
}
