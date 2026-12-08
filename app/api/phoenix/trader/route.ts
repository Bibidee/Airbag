import { NextResponse } from "next/server";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { parseTraderState } from "@/lib/phoenix";
import { phoenixClient, solPrice } from "@/lib/phoenix-server";
export const dynamic = "force-dynamic";

/** Read-only: fetch a wallet's Phoenix trader state and parse it into an eligible V1 position or explicit rejections. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 30)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "30" } });
  const u = new URL(req.url);
  const authority = u.searchParams.get("authority");
  const sub = Number(u.searchParams.get("sub") ?? 0);
  if (!isPubkey(authority) || !Number.isInteger(sub) || sub < 0 || sub > 8) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const [client, px] = await Promise.all([phoenixClient(), solPrice()]);
    const t: any = await client.api.traders().getTraderStateSnapshot(authority, { traderPdaIndex: 0 });
    const snap = JSON.parse(JSON.stringify(t.snapshot ?? t, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    const res = parseTraderState({ ...snap, authority, traderKey: t.traderKey ?? snap.traderKey }, px.price, 2, { subaccountIndex: sub });
    return NextResponse.json({ result: res, price: px, fetchedAt: Date.now() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const m = (e as Error).message ?? "";
    if (/404|not found|no trader/i.test(m)) return NextResponse.json({ result: { ok: false, rejections: [{ code: "no_account", message: "No Phoenix account found for this wallet." }] }, fetchedAt: Date.now() });
    return NextResponse.json({ error: "phoenix_unavailable" }, { status: 503 });
  }
}
